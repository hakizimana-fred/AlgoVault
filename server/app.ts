import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { LANGUAGES, type Finding, type Language, type RunResult, type TestCase } from '../shared/types.ts';
import { CATALOG } from '../catalog/problems.ts';
import { autoBackupIfDue, exportAll, exportSolutionsMarkdown, restoreAll } from './core/backup.ts';
import { getContent, loadContent } from './core/catalog.ts';
import { buildDashboard } from './core/dashboard.ts';
import * as pg from './core/progress.ts';
import { HttpError } from './core/progress.ts';
import { localDate, type Rating } from './core/scheduler.ts';
import { getSettings, saveSettings, schedulerConfig, type Settings } from './core/settings.ts';
import { backupDir, createBackup, dataDir, listBackups, pruneBackups } from './db/db.ts';
import { runTests } from './exec/run.ts';
import { traceTest } from './trace/run.ts';
import { diagnose } from './learn/detective.ts';
import * as ls from './learn/store.ts';
import { experimentMeta, runBenchmark } from './learn/bench.ts';
import { buildLearningSummary } from './learn/analytics.ts';
import { QUESTION_VIEWS, gradeDiagnostic } from './learn/diagnostic.ts';
import { loadAttempts, patternStats, pickNext, recommendedMode, recordAnswer } from './learn/patterns.ts';
import { ITEMS, MODES, PATTERNS, guidedOptions, type ModeId } from '../shared/patterns.ts';
import { buildJournal, compareSubmissions, listKb, saveExplanation, searchKb } from './learn/journal.ts';
import * as trials from './learn/trials.ts';
import * as chal from './learn/challenge-api.ts';
import { exerciseViews, findExercise } from './learn/complexity-exercises.ts';
import { coachFor, referenceFor } from '../shared/coach.ts';
import { handleAi } from './ai/api.ts';
import { aiHintUsed } from './ai/hints.ts';
import ts from 'typescript';
import { detectIsolation, isolationLabel, pythonAvailable } from './exec/sandbox.ts';
import { pythonStarter } from './exec/python-starter.ts';

export interface AppOptions { db: DatabaseSync; dbPath: string; port: number; uiDir?: string; devOrigins?: string[]; startupNotice?: string }

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.png': 'image/png', '.ico': 'image/x-icon', '.map': 'application/json',
};

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const isStr = typeof body === 'string';
  res.writeHead(status, { 'Content-Type': isStr ? 'text/plain; charset=utf-8' : 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(isStr ? body : JSON.stringify(body));
}

async function readBody(req: IncomingMessage, limit: number): Promise<unknown> {
  const chunks: Buffer[] = []; let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > limit) throw new HttpError(413, 'Request body too large');
    chunks.push(c as Buffer);
  }
  if (!size) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'Invalid JSON body'); }
}

/** Simple FIFO limiter so a burst of runs can't start many sandboxes at once. */
class Limiter {
  private active = 0; private queue: (() => void)[] = [];
  private max: number;
  constructor(max: number) { this.max = max; }
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) await new Promise<void>((r) => this.queue.push(r));
    this.active++;
    try { return await fn(); } finally { this.active--; this.queue.shift()?.(); }
  }
}

function stripTypes(starter: string): string {
  return ts.transpileModule(starter, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None, removeComments: false } }).outputText;
}

const asLang = (v: unknown): Language => { if (!LANGUAGES.includes(v as Language)) throw new HttpError(400, `language must be one of: ${LANGUAGES.join(', ')}`); return v as Language; };
const asInt = (v: string | undefined): number => { const n = Number(v); if (!Number.isInteger(n)) throw new HttpError(400, 'Bad id'); return n; };

export function createApp(opts: AppOptions): Server {
  const { db } = opts;
  const limiter = new Limiter(2);
  const allowedHosts = new Set([`127.0.0.1:${opts.port}`, `localhost:${opts.port}`, ...(opts.devOrigins ?? []).map((o) => new URL(o).host)]);
  const allowedOrigins = new Set([`http://127.0.0.1:${opts.port}`, `http://localhost:${opts.port}`, ...(opts.devOrigins ?? [])]);

  const problemOr404 = (id: number) => { const p = pg.getProblemRow(db, id); if (!p) throw new HttpError(404, `Unknown problem ${id}`); return p; };

  async function execute(id: number, body: Record<string, unknown>, kind: 'run' | 'submit'): Promise<{ result: RunResult; submissionId: number; review?: unknown; findings: Finding[] }> {
    problemOr404(id);
    const content = getContent(id);
    if (!content) throw new HttpError(409, 'This problem has no local test suite yet.');
    const language = asLang(body.language);
    const code = String(body.code ?? '');
    if (code.length > 200_000) throw new HttpError(413, 'Source code too large');
    const mode = body.mode === 'review' ? 'review' : 'practice';
    const settings = getSettings(db);
    pg.saveDraft(db, id, language, mode, code); // 1. save the current code first

    let tests: TestCase[] = content.tests;
    if (kind === 'run') {
      if (Array.isArray(body.custom)) {
        tests = (body.custom as { input: unknown }[]).slice(0, 20).map((c, i) => ({ name: `Custom ${i + 1}`, input: c.input, expected: null, noExpected: true }));
      } else if (Array.isArray(body.indices)) {
        const idx = (body.indices as number[]).filter((i) => Number.isInteger(i) && content.tests[i]);
        tests = idx.map((i) => content.tests[i]!);
        if (!tests.length) throw new HttpError(400, 'No valid test indices');
      }
    }
    const result = await limiter.run(() => runTests({ language, code, spec: content.spec, tests, limits: settings.limits, typeCheck: settings.typeCheck }));
    // Keep original suite indices when a subset was run.
    if (kind === 'run' && Array.isArray(body.indices) && !Array.isArray(body.custom)) {
      const idx = (body.indices as number[]).filter((i) => Number.isInteger(i) && content.tests[i]);
      result.results.forEach((r, k) => { r.index = idx[k]!; });
    }
    const coachLevel = ls.getCoachProgress(db, id).maxLevel;
    const usedHints = body.usedHints === true || coachLevel > 0 || aiHintUsed(db, id);
    const submissionId = pg.recordSubmission(db, { problemId: id, kind, mode, language, code, usedHints, result });
    let review: unknown;
    if (kind === 'submit' && result.status === 'ACCEPTED' && mode === 'practice') {
      pg.ensureReviewScheduled(db, id, schedulerConfig(settings));
      review = pg.getReview(db, id);
    }
    // Diagnose only real test outcomes on the problem's own suite; custom-input runs have no expected values.
    // The static rules read TypeScript syntax, so Python gets the run-based findings only.
    const findings = Array.isArray(body.custom) ? [] : diagnose({ code: language === 'python' ? '' : code, spec: content.spec, run: result });
    if (findings.length) ls.saveFindings(db, submissionId, findings);
    return { result, submissionId, review, findings };
  }

  async function route(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const m = req.method ?? 'GET';
    const path = url.pathname;
    let g: RegExpExecArray | null;

    if (path.startsWith('/api/ai/')) {
      await handleAi({ db, req, res, path, method: m, url, body: async (l) => (await readBody(req, l)) as Record<string, unknown>, send: (st, b, h) => send(res, st, b, h), run: (f) => limiter.run(f) });
      return;
    }
    if (path === '/api/status' && m === 'GET') {
      return send(res, 200, {
        app: 'AlgoVault', version: '0.1.0', dataDir: dataDir(), dbPath: opts.dbPath, backupDir: backupDir(), isolation: isolationLabel(detectIsolation()),
        python: pythonAvailable(),
        isolated: detectIsolation() === 'bwrap', node: process.version, notice: opts.startupNotice ?? null, problemsWithTests: Object.keys(loadContent()).length, today: localDate(),
      });
    }
    if (path === '/api/problems' && m === 'GET') {
      return send(res, 200, pg.listProblems(db).map((p) => ({ ...p, hasTests: !!getContent(p.id) })));
    }
    if ((g = /^\/api\/problems\/(\d+)$/.exec(path)) && m === 'GET') {
      const id = asInt(g[1]); const row = problemOr404(id); const content = getContent(id);
      pg.touchProblem(db, id);
      const drafts = pg.getDrafts(db, id);
      return send(res, 200, {
        problem: row,
        statement: (db.prepare('SELECT body, source, updated_at FROM statements WHERE problem_id = ?').get(id) as Record<string, string> | undefined) ?? null,
        content: content ? { summary: content.summary, starterJs: stripTypes(content.starter), starterPy: pythonStarter(content), hints: content.hints, constraints: content.constraints, spec: content.spec, starter: content.starter, tests: content.tests.map((t, i) => ({ index: i, name: t.name, input: t.input, expected: t.expected })) } : null,
        drafts, notes: pg.getNotes(db, id), review: pg.getReview(db, id) ?? null,
      });
    }
    if ((g = /^\/api\/problems\/(\d+)\/draft$/.exec(path)) && m === 'PUT') {
      const id = asInt(g[1]); problemOr404(id); const b = (await readBody(req, 400_000)) as Record<string, unknown>;
      if (String(b.code ?? '').length > 200_000) throw new HttpError(413, 'Source code too large');
      pg.saveDraft(db, id, asLang(b.language), b.mode === 'review' ? 'review' : 'practice', String(b.code ?? ''));
      return send(res, 200, { ok: true, savedAt: new Date().toISOString() });
    }
    if ((g = /^\/api\/problems\/(\d+)\/(run|submit)$/.exec(path)) && m === 'POST') {
      const id = asInt(g[1]); const b = (await readBody(req, 400_000)) as Record<string, unknown>;
      return send(res, 200, await execute(id, b, g[2] as 'run' | 'submit'));
    }

    if ((g = /^\/api\/problems\/(\d+)\/trace$/.exec(path)) && m === 'POST') {
      const id = asInt(g[1]); problemOr404(id); const content = getContent(id);
      if (!content) throw new HttpError(409, 'This problem has no local test suite yet.');
      const b = (await readBody(req, 400_000)) as Record<string, unknown>;
      const code = String(b.code ?? '');
      if (code.length > 200_000) throw new HttpError(413, 'Source code too large');
      if (b.language === 'python') throw new HttpError(409, 'Step-by-step tracing is available for TypeScript and JavaScript only.');
      let test: TestCase;
      if (b.custom !== undefined) test = { name: 'Custom input', input: b.custom, expected: null, noExpected: true };
      else { const i = Number(b.index ?? 0); const t = content.tests[i]; if (!Number.isInteger(i) || !t) throw new HttpError(400, 'No such test index'); test = t; }
      const result = await limiter.run(() => traceTest({ code, spec: content.spec, test, limits: getSettings(db).limits }));
      return send(res, 200, result);
    }
    if ((g = /^\/api\/problems\/(\d+)\/coach$/.exec(path)) && m === 'GET') {
      const id = asInt(g[1]); const row = problemOr404(id); const content = getContent(id);
      const progress = ls.getCoachProgress(db, id);
      const asked = Number(url.searchParams.get('level') ?? progress.maxLevel);
      const level = Math.max(0, Math.min(progress.maxLevel, Number.isInteger(asked) ? asked : 0));
      const coach = coachFor(id, row.patterns, content?.hints ?? [], level);
      const references = Object.fromEntries(progress.revealed.map((st) => [st, referenceFor(id, st)]));
      return send(res, 200, { ...coach, level, maxLevel: progress.maxLevel, answers: progress.answers, revealed: progress.revealed, references });
    }
    if ((g = /^\/api\/problems\/(\d+)\/coach\/level$/.exec(path)) && m === 'POST') {
      const id = asInt(g[1]); problemOr404(id); const b = (await readBody(req, 1000)) as { level?: number };
      return send(res, 200, ls.raiseLevel(db, id, Number(b.level)));
    }
    if ((g = /^\/api\/problems\/(\d+)\/coach\/answer$/.exec(path)) && m === 'PUT') {
      const id = asInt(g[1]); problemOr404(id); const b = (await readBody(req, 20_000)) as { step?: string; answer?: string };
      return send(res, 200, ls.saveAnswer(db, id, String(b.step ?? ''), String(b.answer ?? '')));
    }
    if ((g = /^\/api\/problems\/(\d+)\/coach\/reveal$/.exec(path)) && m === 'POST') {
      const id = asInt(g[1]); problemOr404(id); const b = (await readBody(req, 1000)) as { step?: string };
      const step = String(b.step ?? ''); const ref = referenceFor(id, step);
      if (!ref) throw new HttpError(404, 'There is no authored reference answer for this step of this problem.');
      ls.markRevealed(db, id, step);
      return send(res, 200, { step, reference: ref });
    }

    if (path === '/api/complexity/experiments' && m === 'GET') return send(res, 200, experimentMeta());
    if (path === '/api/complexity/run' && m === 'POST') {
      const b = (await readBody(req, 100_000)) as { experiment?: string; impls?: string[]; custom?: { name: string; code: string }; predictions?: Record<string, string> };
      const preds = b.predictions ?? {};
      if (!b.experiment || !experimentMeta().some((e) => e.id === b.experiment)) throw new HttpError(400, 'Unknown experiment');
      const meta = experimentMeta().find((e) => e.id === b.experiment)!;
      const need = (b.impls ?? meta.impls.map((i) => i.id));
      if (need.some((i) => !preds[i])) throw new HttpError(409, 'Predict how each implementation scales before running the experiment.');
      let out;
      try { out = await limiter.run(() => runBenchmark({ experiment: b.experiment!, impls: b.impls, custom: b.custom })); } catch (e) { throw new HttpError(400, (e as Error).message); }
      db.prepare('INSERT INTO complexity_runs(experiment, predictions_json, results_json, created_at) VALUES(?,?,?,?)').run(b.experiment, JSON.stringify(preds), JSON.stringify(out.series), new Date().toISOString());
      return send(res, 200, out);
    }
    if (path === '/api/complexity/exercises' && m === 'GET') {
      const rows = db.prepare('SELECT exercise_id, MAX(correct) AS ok, COUNT(*) AS n FROM complexity_answers GROUP BY exercise_id').all() as { exercise_id: string; ok: number; n: number }[];
      return send(res, 200, { exercises: exerciseViews(), progress: Object.fromEntries(rows.map((r) => [r.exercise_id, { solved: !!r.ok, attempts: r.n }])) });
    }
    if ((g = /^\/api\/complexity\/exercises\/([\w-]+)\/answer$/.exec(path)) && m === 'POST') {
      const ex = findExercise(g[1]!); if (!ex) throw new HttpError(404, 'Unknown exercise');
      const b = (await readBody(req, 10_000)) as { choice?: string; reasoning?: string };
      const choice = String(b.choice ?? ''); const reasoning = String(b.reasoning ?? '').trim().slice(0, 2000);
      if (!ex.choices.includes(choice)) throw new HttpError(400, 'Pick one of the listed classes');
      if (reasoning.length < 10) throw new HttpError(400, 'Explain your reasoning in a sentence first (at least 10 characters).');
      const correct = choice === ex.answer;
      db.prepare('INSERT INTO complexity_answers(exercise_id, choice, correct, reasoning, created_at) VALUES(?,?,?,?,?)').run(ex.id, choice, correct ? 1 : 0, reasoning, new Date().toISOString());
      return send(res, 200, { correct, answer: ex.answer, explanation: ex.explanation });
    }

    if (path === '/api/learning' && m === 'GET') return send(res, 200, buildLearningSummary(db));
    if (path === '/api/diagnostic' && m === 'GET') {
      const last = db.prepare('SELECT results_json, created_at FROM diagnostic_attempts ORDER BY id DESC LIMIT 1').get() as { results_json: string; created_at: string } | undefined;
      return send(res, 200, { questions: QUESTION_VIEWS, last: last ? { ...(JSON.parse(last.results_json) as object), takenAt: last.created_at } : null });
    }
    if (path === '/api/diagnostic' && m === 'POST') {
      const b = (await readBody(req, 20_000)) as { answers?: Record<string, number> };
      const answers = b.answers ?? {};
      if (typeof answers !== 'object' || Object.values(answers).some((v) => !Number.isInteger(v))) throw new HttpError(400, 'answers must map question ids to option numbers');
      if (Object.keys(answers).length < QUESTION_VIEWS.length) throw new HttpError(400, 'Answer every question (pick “I don’t know” if you are unsure; it counts as not yet known, not as a penalty).');
      const result = gradeDiagnostic(answers);
      db.prepare('INSERT INTO diagnostic_attempts(answers_json, results_json, created_at) VALUES(?,?,?)').run(JSON.stringify(answers), JSON.stringify(result), new Date().toISOString());
      return send(res, 200, result);
    }

    if (path === '/api/patterns/meta' && m === 'GET') {
      const attempts = loadAttempts(db);
      return send(res, 200, { patterns: PATTERNS.map(({ synonyms: _s, ...p }) => p), modes: MODES, recommended: recommendedMode(attempts), stats: patternStats(attempts), itemCount: ITEMS.length });
    }
    if (path === '/api/patterns/next' && m === 'GET') {
      const mode = (url.searchParams.get('mode') ?? 'guided') as ModeId; if (!['guided', 'open', 'blind'].includes(mode)) throw new HttpError(400, 'bad mode');
      const { item, reason } = pickNext(loadAttempts(db), mode, url.searchParams.get('not') ?? undefined);
      return send(res, 200, { id: item.id, mode, reason, title: mode === 'blind' ? null : item.title, statement: item.statement, constraints: item.constraints, clues: mode === 'guided' ? item.clues : [], options: mode === 'guided' ? guidedOptions(item) : mode === 'open' ? PATTERNS.map((p) => p.id) : null });
    }
    if ((g = /^\/api\/patterns\/([\w-]+)\/answer$/.exec(path)) && m === 'POST') {
      const r = recordAnswer(db, g[1]!, (await readBody(req, 20_000)) as Record<string, unknown>);
      const it = r.item;
      return send(res, 200, { attemptId: r.id, grade: r.grade, detected: r.detected, reveal: { title: it.title, primary: it.primary, also: it.also, straightforward: it.straightforward, inefficiency: it.inefficiency, signals: it.signals, why: it.why, compare: it.compare ?? null } });
    }
    if ((g = /^\/api\/patterns\/attempts\/(\d+)\/self-grade$/.exec(path)) && m === 'POST') {
      const row = db.prepare("SELECT mode FROM pattern_attempts WHERE id = ?").get(asInt(g[1])) as { mode: string } | undefined;
      if (!row) throw new HttpError(404, 'No such attempt');
      if (row.mode !== 'blind') throw new HttpError(409, 'Only blind-mode answers (free text) can be self-graded');
      db.prepare('UPDATE pattern_attempts SET correct = 1, self_graded = 1 WHERE id = ?').run(asInt(g[1])); return send(res, 200, { ok: true });
    }

    if (path === '/api/trace-free' && m === 'POST') {
      const b = (await readBody(req, 60_000)) as { code?: string; fn?: string; args?: unknown };
      const code = String(b.code ?? ''); const fn = String(b.fn ?? 'solve');
      if (code.length > 20_000) throw new HttpError(413, 'Code too long for the lab (20,000 characters)');
      if (!/^[A-Za-z_$][\w$]*$/.test(fn)) throw new HttpError(400, 'Function name must be an identifier');
      if (!Array.isArray(b.args) || b.args.length > 6) throw new HttpError(400, 'args must be an array of at most 6 arguments');
      if (JSON.stringify(b.args).length > 10_000) throw new HttpError(413, 'Arguments too large');
      const spec = { kind: 'function' as const, fn, params: b.args.map((_, i) => ({ name: `arg${i}`, type: 'any' })), returns: { type: 'any' }, compare: 'exact' as const };
      const limits = { ...getSettings(db).limits, perTestMs: Math.min(getSettings(db).limits.perTestMs, 3000) };
      return send(res, 200, await limiter.run(() => traceTest({ code, spec, test: { input: b.args, expected: null, noExpected: true }, limits })));
    }
    if (path === '/api/dp/attempt' && m === 'POST') {
      const b = (await readBody(req, 2000)) as { problem?: string; mode?: string; checks?: number; reveals?: number };
      if (!['stairs', 'coins', 'lcs', 'knapsack', 'grid', 'edit'].includes(String(b.problem)) || !['guided', 'partial', 'blank'].includes(String(b.mode))) throw new HttpError(400, 'bad problem or mode');
      db.prepare('INSERT INTO dp_attempts(problem, mode, checks, reveals, created_at) VALUES(?,?,?,?,?)').run(String(b.problem), String(b.mode), Math.max(0, Math.floor(Number(b.checks) || 0)), Math.max(0, Math.floor(Number(b.reveals) || 0)), new Date().toISOString());
      return send(res, 200, { ok: true });
    }

    if ((g = /^\/api\/problems\/(\d+)\/journal$/.exec(path)) && m === 'GET') return send(res, 200, buildJournal(db, asInt(g[1])));
    if ((g = /^\/api\/problems\/(\d+)\/explanation$/.exec(path)) && m === 'POST') { const b = (await readBody(req, 20_000)) as { text?: string }; return send(res, 200, saveExplanation(db, asInt(g[1]), String(b.text ?? ''))); }
    if ((g = /^\/api\/problems\/(\d+)\/compare$/.exec(path)) && m === 'GET') return send(res, 200, compareSubmissions(db, asInt(g[1]), asInt(url.searchParams.get('a') ?? ''), asInt(url.searchParams.get('b') ?? '')));
    if (path === '/api/kb/search' && m === 'GET') return send(res, 200, searchKb(db, String(url.searchParams.get('q') ?? '').slice(0, 200)));
    if (path === '/api/kb' && m === 'GET') return send(res, 200, listKb(db));

    if (path === '/api/challenges/templates' && m === 'GET') return send(res, 200, chal.templateMeta());
    if (path === '/api/challenges/generate' && m === 'POST') { const r = chal.parseReq((await readBody(req, 10_000)) as Record<string, unknown>); return send(res, 200, await limiter.run(() => chal.generate(r))); }
    if (path === '/api/challenges/run' && m === 'POST') {
      const b = (await readBody(req, 300_000)) as Record<string, unknown>; const r = chal.parseReq(b); const code = String(b.code ?? '');
      if (code.length > 100_000) throw new HttpError(413, 'Source code too large');
      chal.putDraft(db, chal.keyOf(r), code); // save first: a failed run must never lose the learner's code
      return send(res, 200, await limiter.run(() => chal.run(db, r, code, asLang(b.language), { perTestMs: getSettings(db).limits.perTestMs })));
    }
    if (path === '/api/challenges/reveal' && m === 'POST') { const b = (await readBody(req, 10_000)) as Record<string, unknown>; return send(res, 200, await limiter.run(() => chal.reveal(db, chal.parseReq(b), Number(b.level)))); }
    if (path === '/api/challenges/draft' && m === 'GET') return send(res, 200, chal.getDraft(db, String(url.searchParams.get('key') ?? '')));
    if (path === '/api/challenges/draft' && m === 'PUT') { const b = (await readBody(req, 300_000)) as { key?: string; code?: string }; chal.putDraft(db, String(b.key ?? ''), String(b.code ?? '')); return send(res, 200, { ok: true }); }
    if (path === '/api/challenges/progress' && m === 'GET') return send(res, 200, db.prepare('SELECT template, mode, COUNT(*) AS solved FROM challenge_state WHERE solved_at IS NOT NULL GROUP BY template, mode').all());

    if (path === '/api/trials' && m === 'GET') return send(res, 200, trials.listTrials(db));
    if (path === '/api/trials' && m === 'POST') return send(res, 200, trials.trialView(db, trials.startTrial(db).id));
    if ((g = /^\/api\/trials\/(\d+)$/.exec(path)) && m === 'GET') return send(res, 200, trials.trialView(db, asInt(g[1])));
    if ((g = /^\/api\/trials\/(\d+)\/answer$/.exec(path)) && m === 'POST') { const b = (await readBody(req, 60_000)) as Record<string, unknown>; return send(res, 200, await limiter.run(() => trials.answer(db, asInt(g![1]), b))); }
    if ((g = /^\/api\/trials\/(\d+)\/code$/.exec(path)) && m === 'PUT') { const b = (await readBody(req, 300_000)) as { code?: string }; trials.setCode(db, asInt(g[1]), String(b.code ?? '')); return send(res, 200, { ok: true }); }
    if ((g = /^\/api\/trials\/(\d+)\/run$/.exec(path)) && m === 'POST') { const b = (await readBody(req, 300_000)) as Record<string, unknown>; return send(res, 200, await limiter.run(() => trials.runCode(db, asInt(g![1]), String(b.code ?? ''), asLang(b.language ?? 'typescript'), { perTestMs: getSettings(db).limits.perTestMs }))); }
    if ((g = /^\/api\/trials\/(\d+)\/abandon$/.exec(path)) && m === 'POST') { trials.abandonTrial(db, asInt(g[1])); return send(res, 200, { ok: true }); }
    if (path === '/api/learn-events' && m === 'POST') {
      const b = (await readBody(req, 2000)) as { kind?: string; problemId?: number; detail?: unknown };
      if (!['finding_hint', 'finding_detail'].includes(String(b.kind))) throw new HttpError(400, 'unknown event kind');
      ls.logEvent(db, String(b.kind), Number.isInteger(b.problemId) ? Number(b.problemId) : null, b.detail ?? null);
      return send(res, 200, { ok: true });
    }
    if ((g = /^\/api\/problems\/(\d+)\/submissions$/.exec(path)) && m === 'GET') {
      const id = asInt(g[1]); problemOr404(id);
      return send(res, 200, pg.listSubmissions(db, id, { mode: url.searchParams.get('mode') ?? undefined, limit: 100 }));
    }
    if ((g = /^\/api\/submissions\/(\d+)$/.exec(path)) && m === 'GET') {
      const s = pg.getSubmission(db, asInt(g[1])); if (!s) throw new HttpError(404, 'No such submission');
      return send(res, 200, s);
    }
    if ((g = /^\/api\/problems\/(\d+)\/notes$/.exec(path)) && m === 'PUT') {
      const id = asInt(g[1]); problemOr404(id); pg.saveNotes(db, id, (await readBody(req, 400_000)) as Partial<pg.Notes>);
      return send(res, 200, pg.getNotes(db, id));
    }
    if ((g = /^\/api\/problems\/(\d+)\/statement$/.exec(path)) && m === 'PUT') {
      const id = asInt(g[1]); problemOr404(id); const b = (await readBody(req, 400_000)) as { body?: string; source?: string };
      const body = String(b.body ?? '');
      if (!body.trim()) db.prepare('DELETE FROM statements WHERE problem_id = ?').run(id);
      else db.prepare(`INSERT INTO statements(problem_id, body, source, updated_at) VALUES(?,?,?,?) ON CONFLICT(problem_id) DO UPDATE SET body=excluded.body, source=excluded.source, updated_at=excluded.updated_at`).run(id, body, String(b.source ?? ''), new Date().toISOString());
      return send(res, 200, { ok: true });
    }
    if ((g = /^\/api\/problems\/(\d+)\/bookmark$/.exec(path)) && m === 'PUT') {
      const id = asInt(g[1]); problemOr404(id); const b = (await readBody(req, 1000)) as { value?: boolean };
      pg.setBookmark(db, id, b.value === true); return send(res, 200, { bookmarked: b.value === true });
    }
    if ((g = /^\/api\/problems\/(\d+)\/time$/.exec(path)) && m === 'POST') {
      const id = asInt(g[1]); problemOr404(id); const b = (await readBody(req, 1000)) as { seconds?: number };
      pg.addTime(db, id, Number(b.seconds) || 0); return send(res, 200, { ok: true });
    }
    if ((g = /^\/api\/problems\/(\d+)\/review$/.exec(path)) && m === 'POST') {
      const id = asInt(g[1]); problemOr404(id); const b = (await readBody(req, 1000)) as { rating?: Rating };
      if (!['again', 'hard', 'good', 'easy'].includes(String(b.rating))) throw new HttpError(400, 'rating must be again|hard|good|easy');
      return send(res, 200, pg.rateReview(db, id, b.rating as Rating, schedulerConfig(getSettings(db))));
    }
    if (path === '/api/reviews/due' && m === 'GET') {
      const due = pg.dueReviews(db);
      return send(res, 200, due.map((r) => ({ ...r, title: CATALOG.find((p) => p.id === r.problemId)?.title, hasTests: !!getContent(r.problemId) })));
    }
    if (path === '/api/dashboard' && m === 'GET') return send(res, 200, buildDashboard(db));
    if (path === '/api/settings' && m === 'GET') return send(res, 200, getSettings(db));
    if (path === '/api/settings' && m === 'PUT') return send(res, 200, saveSettings(db, (await readBody(req, 20_000)) as Partial<Settings>));

    if (path === '/api/backups' && m === 'GET') return send(res, 200, listBackups().map(({ path: _p, ...b }) => b));
    if (path === '/api/backups' && m === 'POST') {
      const p = createBackup(db, 'manual'); pruneBackups(getSettings(db).backupKeep);
      return send(res, 200, { path: p });
    }
    if (path === '/api/export' && m === 'GET') {
      return send(res, 200, JSON.stringify(exportAll(db)), { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="algovault-export-${localDate()}.json"` });
    }
    if (path === '/api/export/solutions' && m === 'GET') {
      return send(res, 200, exportSolutionsMarkdown(db), { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': `attachment; filename="algovault-solutions-${localDate()}.md"` });
    }
    if (path === '/api/restore' && m === 'POST') {
      return send(res, 200, restoreAll(db, await readBody(req, 300_000_000)));
    }
    throw new HttpError(404, 'Not found');
  }

  function serveStatic(res: ServerResponse, pathname: string): void {
    const root = opts.uiDir!;
    let file = normalize(join(root, pathname === '/' ? 'index.html' : pathname));
    if (!file.startsWith(root)) return send(res, 403, 'Forbidden');
    if (!existsSync(file) || !statSync(file).isFile()) file = join(root, 'index.html'); // SPA fallback
    const ext = extname(file);
    res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff',
      // Everything is served from this origin; no remote resources are permitted.
      'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'" });
    res.end(readFileSync(file));
  }

  const server = createServer((req, res) => {
    // DNS-rebinding / cross-site protection: only our own origin may talk to this service.
    const host = req.headers.host ?? '';
    const origin = req.headers.origin;
    if (!allowedHosts.has(host)) return send(res, 403, { error: 'Forbidden host' });
    if (origin && !allowedOrigins.has(origin)) return send(res, 403, { error: 'Forbidden origin' });
    const url = new URL(req.url ?? '/', `http://${host}`);
    if (!url.pathname.startsWith('/api/')) {
      if (opts.uiDir && req.method === 'GET') return serveStatic(res, decodeURIComponent(url.pathname));
      return send(res, 404, { error: 'Not found' });
    }
    if (req.method !== 'GET' && req.headers['x-algovault'] !== '1') return send(res, 403, { error: 'Missing X-AlgoVault header' });
    route(req, res, url).catch((e: unknown) => {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      console.error(e);
      send(res, 500, { error: `Internal error: ${(e as Error).message}` });
    });
  });
  server.requestTimeout = 120_000;
  return server;
}

export { autoBackupIfDue };
