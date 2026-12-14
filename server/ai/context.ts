// Context builder: assembles what the model is allowed to see, locally, with filtering and hard size limits.
// The ground truth about test results is read from the database (the runner's records), never from the browser.
import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';
import type { MentorMode } from '../../shared/ai.ts';
import { getContent } from '../core/catalog.ts';
import { pythonStarter } from '../exec/python-starter.ts';
import type { ProblemContent } from '../../shared/types.ts';
import * as pg from '../core/progress.ts';
import { buildLearningSummary } from '../learn/analytics.ts';
import { skillsOfProblem, type Skill } from '../learn/model.ts';
import * as ls from '../learn/store.ts';
import { getHintState } from './hints.ts';

export interface RunFacts { id: number; kind: string; status: string; passed: number; total: number; at: string; sameCode: boolean; allTests: boolean; failures: { index: number; name: string; input: string; expected: string; actual: string; error: string }[]; diagnostics: string[]; findings: string[]; message: string }
export interface ContextInput {
  mode: MentorMode; hintLevel?: number; strict: boolean;
  problem?: { id: number; title: string; difficulty: string; topic: string; tags: string[]; summary: string; statement: string; constraints: string[]; examples: { input: string; expected: string }[]; prerequisites: string[]; authoredHints: string[] };
  learner?: { skills: string[]; attempts: string; mistakes: string[]; hints: string; misconceptions: string[]; ownNotes: string };
  workspace?: { language: string; code: string; starterUnchanged: boolean; run: RunFacts | null; trace?: string };
  learning?: { objective: string; curriculum: string[] };
  extra?: { name: string; body: string }[];
}
export interface BuiltContext { text: string; sections: { name: string; chars: number; truncated: boolean }[]; approxTokens: number; stale: boolean; ground: string; confirmedPass: boolean; ran: boolean }

export const approxTokens = (chars: number): number => Math.ceil(chars / 3.5);
const clip = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, Math.max(0, n - 1))}…`);
const show = (v: unknown, max = 160): string => { let s: string; try { s = JSON.stringify(v) ?? 'undefined'; } catch { s = String(v); } return clip(s, max); };
/** Untrusted text may not contain our marker characters, so it cannot fake the end of its own block. */
const defang = (s: string): string => s.replaceAll('<<<', '‹‹‹').replaceAll('>>>', '›››');

interface Sec { name: string; body: string; priority: number; min: number; trusted?: boolean; truncated: boolean }

const OBJECTIVE: Record<MentorMode, string> = {
  ask: 'Answer the question using the learner\'s own problem and code.', hint: 'Give exactly the requested hint level and nothing beyond it.', socratic: 'Help the learner find the next step of their own reasoning by asking questions.',
  debug: 'Help the learner locate and understand the cause of the failure, not just patch it.', review: 'Give an honest review that separates confirmed bugs from possible concerns.', complexity: 'Help the learner derive and justify the complexity themselves.',
  dp: 'Help the learner derive state, transition, base cases and order, and justify why they fit.', concept: 'Build understanding of the concept, then check it.', visual: 'Pick a visualization AlgoVault can draw deterministically.',
};

function problemText(p: NonNullable<ContextInput['problem']>): string {
  const lines = [`Title: ${p.title}`, `Difficulty: ${p.difficulty}`, `Topic: ${p.topic}`, `Tags: ${p.tags.join(', ') || 'none'}`, p.prerequisites.length ? `Prerequisite skills: ${p.prerequisites.join(', ')}` : '', `Summary: ${p.summary}`];
  if (p.statement) lines.push(`Statement (pasted by the learner): ${p.statement}`);
  if (p.constraints.length) lines.push('Constraints:', ...p.constraints.map((c) => `- ${c}`));
  if (p.examples.length) lines.push('Examples (input -> expected output):', ...p.examples.map((e) => `- ${e.input} -> ${e.expected}`));
  if (p.authoredHints.length) lines.push('Authored hints (do not reveal more than the requested level):', ...p.authoredHints.map((h) => `- ${h}`));
  return lines.filter(Boolean).join('\n');
}

export function groundTruth(run: RunFacts | null, hasTests: boolean): { text: string; confirmedPass: boolean; ran: boolean; stale: boolean } {
  if (!hasTests) return { text: 'No local test suite exists for this material, so nothing about passing tests can be confirmed.', confirmedPass: false, ran: false, stale: false };
  if (!run) return { text: 'No run is recorded for this problem yet. Nothing is confirmed about whether the learner\'s code passes.', confirmedPass: false, ran: false, stale: false };
  const confirmedPass = run.status === 'ACCEPTED' && run.sameCode && run.allTests;
  const scope = run.sameCode ? 'on the code currently in the editor' : 'on EARLIER code: the editor has changed since, so this result may not apply to the current code';
  const sub = run.allTests ? '' : ` (a subset of the suite: ${run.total} test(s))`;
  const text = `Latest runner result (${run.kind} at ${run.at}${sub}): ${run.status}, ${run.passed}/${run.total} passed, ${scope}. ${confirmedPass ? 'The runner CONFIRMS all local tests pass for the current code.' : 'The runner has NOT confirmed that the current code passes all local tests.'}`;
  return { text, confirmedPass, ran: true, stale: !run.sameCode };
}

/** Builds the context block within `budgetChars`. Lowest-priority sections are shrunk first; the result lists every truncation. */
export function buildContext(inp: ContextInput, budgetChars: number, nonce = randomBytes(6).toString('hex')): BuiltContext {
  const secs: Sec[] = [];
  const add = (name: string, body: string | undefined, priority: number, cap: number, min = 120, trusted = false) => {
    if (!body || !body.trim()) return;
    secs.push({ name, body: clip(body, cap), priority, min, trusted, truncated: body.length > cap });
  };
  const hasTests = !!inp.problem && !!inp.workspace;
  const gt = groundTruth(inp.workspace?.run ?? null, hasTests);
  const run = inp.workspace?.run ?? null;
  if (inp.problem) add('problem', problemText(inp.problem), 2, 2600, 400);
  if (inp.workspace) {
    add('code', `Language: ${inp.workspace.language}\n${inp.workspace.starterUnchanged ? '(the learner has not changed the starter code yet)\n' : ''}${inp.workspace.code}`, 2, 6000, 300);
    if (run) {
      const parts: string[] = [];
      if (run.message) parts.push(`Message: ${run.message}`);
      if (run.diagnostics.length) parts.push('Compiler diagnostics:', ...run.diagnostics.slice(0, 6).map((d) => `- ${d}`));
      if (run.failures.length) parts.push('Failed tests (first few):', ...run.failures.slice(0, 3).map((f) => `- ${f.name}: input ${f.input}; expected ${f.expected}; got ${f.actual}${f.error ? `; error: ${f.error}` : ''}`));
      if (run.findings.length) parts.push('Wrong Answer Detective observations (rule-based, not AI):', ...run.findings.slice(0, 4).map((f) => `- ${f}`));
      add('run-details', parts.join('\n'), 3, 2600, 200);
    }
    add('trace', inp.workspace.trace, 6, 1600, 100);
  }
  if (inp.learner) {
    add('learner', [`Skills (state, confidence, evidence count): ${inp.learner.skills.join('; ') || 'no evidence yet'}`, `Attempts on this problem: ${inp.learner.attempts}`, inp.learner.mistakes.length ? `Earlier mistakes on this problem: ${inp.learner.mistakes.join('; ')}` : '', `Help used: ${inp.learner.hints}`, inp.learner.ownNotes ? `The learner's own note about mistakes: ${inp.learner.ownNotes}` : ''].filter(Boolean).join('\n'), 5, 1300, 150);
    if (inp.learner.misconceptions.length) add('misconceptions', inp.learner.misconceptions.map((m) => `- ${m}`).join('\n'), 5, 700, 100);
  }
  if (inp.learning) add('learning', `Objective: ${inp.learning.objective}\n${inp.learning.curriculum.length ? `Related curriculum: ${inp.learning.curriculum.join('; ')}` : ''}`, 5, 700, 100);
  for (const x of inp.extra ?? []) add(x.name, x.body, 3, 2400, 150);

  // shrink lowest-priority (highest number) sections first until the whole thing fits
  const header = (s: Sec) => `<<<DATA ${s.name} ${nonce}>>>\n${defang(s.body)}\n<<<END ${nonce}>>>`;
  const groundBlock = `<<<GROUND_TRUTH ${nonce}>>>\n${gt.text}\n<<<END ${nonce}>>>`;
  const size = () => secs.reduce((n, s) => n + header(s).length + 2, groundBlock.length + 2);
  for (let guard = 0; size() > budgetChars && guard < 200; guard++) {
    const target = [...secs].sort((a, b) => b.priority - a.priority || b.body.length - a.body.length).find((s) => s.body.length > s.min);
    if (!target) break;
    const excess = size() - budgetChars;
    const next = Math.max(target.min, target.body.length - excess - 20);
    target.body = clip(target.body, next); target.truncated = true;
  }
  const order = [...secs].sort((a, b) => a.priority - b.priority);
  const text = [groundBlock, ...order.map(header)].join('\n\n');
  const sections = [{ name: 'ground-truth', chars: groundBlock.length, truncated: false }, ...order.map((s) => ({ name: s.name, chars: s.body.length, truncated: s.truncated }))];
  return { text, sections, approxTokens: approxTokens(text.length), stale: gt.stale, ground: gt.text, confirmedPass: gt.confirmedPass, ran: gt.ran };
}

// ---------------------------------------------------------------- gathering from the local database
const sameCode = (a: string, b: string): boolean => a.replace(/\s+$/gm, '').trim() === b.replace(/\s+$/gm, '').trim();
const jsOf = (starter: string): string => ts.transpileModule(starter, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
/** True when the code is still one of the untouched starters (TypeScript, its JavaScript form, or the Python one). */
const isStarter = (code: string, content: ProblemContent): boolean => sameCode(code, content.starter) || sameCode(code, jsOf(content.starter)) || sameCode(code, pythonStarter(content));

export interface GatherParams { problemId: number; mode: MentorMode; hintLevel?: number; strict: boolean; code: string; language: string; trace?: string; approach?: string }

export function gatherProblemContext(db: DatabaseSync, p: GatherParams): ContextInput {
  const row = pg.getProblemRow(db, p.problemId)!;
  const content = getContent(p.problemId);
  const stmt = db.prepare('SELECT body FROM statements WHERE problem_id = ?').get(p.problemId) as { body: string } | undefined;
  const prerequisites = skillsOfProblem({ topic: row.topic, patterns: row.patterns });
  const problem: ContextInput['problem'] = {
    id: row.id, title: row.title, difficulty: row.difficulty, topic: row.topic, tags: row.patterns, summary: content?.summary ?? '', statement: clip(stmt?.body ?? '', 1800), constraints: content?.constraints ?? [],
    examples: (content?.tests ?? []).slice(0, 3).map((t) => ({ input: show(t.input), expected: show(t.expected) })), prerequisites,
    authoredHints: p.mode === 'hint' && (p.hintLevel ?? 1) >= 2 ? (content?.hints ?? []).slice(0, 2) : [],
  };

  // learner (only skills relevant to this problem; never the whole history)
  const summary = buildLearningSummary(db);
  const relevant = new Set<Skill>([...prerequisites, 'edge-case reasoning', 'debugging']);
  const skills = summary.skills.filter((s) => relevant.has(s.skill)).map((s) => `${s.skill}: ${s.state}, ${s.confidence} confidence, ${s.evidenceCount} evidence`);
  const misconceptions = summary.weaknesses.filter((w) => w.kind === 'demonstrated' && (!w.skill || relevant.has(w.skill))).slice(0, 3).map((w) => `${w.title} (${w.evidence[0] ?? 'evidence recorded'})`);
  const mistakes = (db.prepare(`SELECT f.category AS c, COUNT(*) AS n FROM submission_findings f JOIN submissions s ON s.id = f.submission_id WHERE s.problem_id = ? AND f.confidence != 'possible' AND f.kind != 'infrastructure' GROUP BY f.category ORDER BY n DESC LIMIT 4`).all(p.problemId) as { c: string; n: number }[]).map((r) => `${r.c} (${r.n}x)`);
  const hs = getHintState(db, p.problemId); const coach = ls.getCoachProgress(db, p.problemId);
  const learner: ContextInput['learner'] = {
    skills, mistakes, misconceptions, attempts: `${row.runs} run(s), ${row.submits} submit(s), ${row.acceptedSubmits} accepted, ${Math.round(row.secondsSpent / 60)} min spent; status ${row.status}`,
    hints: `Coach level ${coach.maxLevel}; AI hints requested ${hs.hintsRequested}, highest level ${hs.maxLevel}`, ownNotes: clip(pg.getNotes(db, p.problemId).mistakes ?? '', 300),
  };

  // workspace: last recorded run from the database
  let run: RunFacts | null = null;
  const last = pg.listSubmissions(db, p.problemId, { limit: 1 })[0];
  if (last) {
    const s = pg.getSubmission(db, last.id)!;
    const results = (s.results as { index: number; name?: string; status: string; input: unknown; expected?: unknown; actual?: unknown; error?: string }[]) ?? [];
    const finds = db.prepare('SELECT symptom, confidence FROM submission_findings WHERE submission_id = ?').all(s.id) as { symptom: string; confidence: string }[];
    run = {
      id: s.id, kind: s.kind, status: s.status, passed: s.passed, total: s.total, at: s.createdAt, sameCode: sameCode(s.code, p.code), allTests: s.total >= (content?.tests.length ?? Infinity),
      failures: results.filter((r) => r.status !== 'passed' && r.status !== 'skipped').slice(0, 3).map((r) => ({ index: r.index, name: r.name ?? `test ${r.index}`, input: show(r.input, 200), expected: show(r.expected, 120), actual: r.status === 'timeout' ? 'time limit exceeded' : show(r.actual, 120), error: clip(r.error ?? '', 240) })),
      diagnostics: s.diagnostics.filter((d) => d.severity === 'error').slice(0, 6).map((d) => `line ${d.line}: ${d.message}`),
      findings: finds.map((f) => `${f.symptom} [${f.confidence}]`), message: clip(s.message ?? '', 300),
    };
  }
  const starterUnchanged = !!content && isStarter(p.code, content);
  return {
    mode: p.mode, hintLevel: p.hintLevel, strict: p.strict, problem, learner,
    workspace: { language: p.language, code: p.code, starterUnchanged, run, trace: p.trace },
    learning: { objective: OBJECTIVE[p.mode], curriculum: row.patterns.slice(0, 4) },
    extra: p.approach ? [{ name: 'learner-approach', body: p.approach }] : [],
  };
}

/** Facts the hint state machine needs: did the learner really try something? */
export function hintFacts(db: DatabaseSync, problemId: number, code: string): { attempts: number; codeChanged: boolean } {
  const row = pg.getProblemRow(db, problemId); const content = getContent(problemId);
  return { attempts: (row?.runs ?? 0) + (row?.submits ?? 0), codeChanged: !!content && code.trim().length > 0 && !isStarter(code, content) };
}
