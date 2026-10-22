import type { DatabaseSync } from 'node:sqlite';
import { templatesFor } from '../../shared/coach.ts';
import { assessExplanation, type Assessment } from '../../shared/explain.ts';
import { diffLines, diffStats, type DiffLine } from '../../shared/diff.ts';
import { HttpError, getNotes, getProblemRow } from '../core/progress.ts';
import { getCoachProgress } from './store.ts';

type Row = Record<string, unknown>;
const TEMPLATE_TO_TRAINER: Record<string, string[]> = {
  hashing: ['hashing'], 'two-pointers': ['two-pointers'], 'sliding-window': ['sliding-window'], 'binary-search': ['binary-search'], stack: ['stack'], 'linked-list': ['linked-list-pointers'],
  'tree-traversal': ['tree-recursion'], 'graph-traversal': ['graph-traversal'], backtracking: ['backtracking'], greedy: ['greedy', 'intervals'], 'dynamic-programming': ['dynamic-programming'], heap: ['heap'], 'bits-math': ['bit-manipulation', 'prefix-sum'], trie: ['trie'],
};
export const relevantPatternIds = (patterns: string[]): string[] => templatesFor(patterns).flatMap((t) => TEMPLATE_TO_TRAINER[t.id] ?? []);

export interface Journal {
  problem: { id: number; title: string; patterns: string[] };
  notes: ReturnType<typeof getNotes>;
  coach: { maxLevel: number; answers: Record<string, string>; revealed: string[] };
  attempts: { id: number; at: string; kind: string; status: string; passed: number; total: number; usedHints: boolean; symptom: string | null }[];
  hints: { coachLevel: number; findingHints: number; findingDetails: number };
  solution: { id: number; at: string; language: string; code: string; usedHints: boolean } | null;
  explanations: { id: number; at: string; text: string; complete: boolean; assessment: Assessment }[];
}

export function buildJournal(db: DatabaseSync, problemId: number): Journal {
  const p = getProblemRow(db, problemId); if (!p) throw new HttpError(404, `Unknown problem ${problemId}`);
  const subs = db.prepare("SELECT id, kind, status, passed, total, used_hints, created_at FROM submissions WHERE problem_id = ? AND mode = 'practice' ORDER BY id").all(problemId) as Row[];
  const sym = new Map<number, string>();
  for (const r of db.prepare("SELECT f.submission_id AS sid, f.symptom, f.confidence FROM submission_findings f JOIN submissions s ON s.id = f.submission_id WHERE s.problem_id = ? AND f.kind != 'infrastructure' ORDER BY CASE f.confidence WHEN 'certain' THEN 0 WHEN 'likely' THEN 1 ELSE 2 END").all(problemId) as Row[]) if (!sym.has(Number(r.sid))) sym.set(Number(r.sid), String(r.symptom));
  const ev = (kind: string) => Number((db.prepare('SELECT COUNT(*) AS n FROM learn_events WHERE problem_id = ? AND kind = ?').get(problemId, kind) as Row).n);
  const acc = db.prepare("SELECT id, language, code, used_hints, created_at FROM submissions WHERE problem_id = ? AND kind = 'submit' AND status = 'ACCEPTED' AND mode = 'practice' ORDER BY id DESC LIMIT 1").get(problemId) as Row | undefined;
  const rel = relevantPatternIds(p.patterns);
  const coach = getCoachProgress(db, problemId);
  return {
    problem: { id: p.id, title: p.title, patterns: p.patterns }, notes: getNotes(db, problemId),
    coach: { maxLevel: coach.maxLevel, answers: coach.answers, revealed: coach.revealed },
    attempts: subs.map((s) => ({ id: Number(s.id), at: String(s.created_at), kind: String(s.kind), status: String(s.status), passed: Number(s.passed), total: Number(s.total), usedHints: !!s.used_hints, symptom: sym.get(Number(s.id)) ?? null })),
    hints: { coachLevel: coach.maxLevel, findingHints: ev('finding_hint'), findingDetails: ev('finding_detail') },
    solution: acc ? { id: Number(acc.id), at: String(acc.created_at), language: String(acc.language), code: String(acc.code), usedHints: !!acc.used_hints } : null,
    explanations: (db.prepare('SELECT id, text, created_at FROM explanations WHERE problem_id = ? ORDER BY id DESC').all(problemId) as Row[]).map((r) => { const a = assessExplanation(problemId, String(r.text), rel); return { id: Number(r.id), at: String(r.created_at), text: String(r.text), complete: a.complete, assessment: a }; }),
  };
}

export function saveExplanation(db: DatabaseSync, problemId: number, text: string): { id: number; assessment: Assessment } {
  const p = getProblemRow(db, problemId); if (!p) throw new HttpError(404, 'Unknown problem');
  const t = text.trim(); if (t.length < 20) throw new HttpError(400, 'Write your explanation first (at least a sentence or two).'); if (t.length > 6000) throw new HttpError(413, 'Explanation too long (6,000 characters).');
  const assessment = assessExplanation(problemId, t, relevantPatternIds(p.patterns));
  const r = db.prepare('INSERT INTO explanations(problem_id, text, complete, assessment_json, created_at) VALUES(?,?,?,?,?)').run(problemId, t, assessment.complete ? 1 : 0, JSON.stringify(assessment), new Date().toISOString());
  return { id: Number(r.lastInsertRowid), assessment };
}

export function compareSubmissions(db: DatabaseSync, problemId: number, a: number, b: number): { a: Row; b: Row; diff: DiffLine[]; stats: ReturnType<typeof diffStats> } {
  const get = (id: number) => db.prepare('SELECT id, problem_id, kind, status, passed, total, language, code, created_at FROM submissions WHERE id = ?').get(id) as Row | undefined;
  const x = get(a), y = get(b);
  if (!x || !y || Number(x.problem_id) !== problemId || Number(y.problem_id) !== problemId) throw new HttpError(404, 'Both submissions must belong to this problem');
  let diff: DiffLine[]; try { diff = diffLines(String(x.code), String(y.code)); } catch (e) { throw new HttpError(413, (e as Error).message); }
  const meta = (r: Row) => ({ id: Number(r.id), kind: String(r.kind), status: String(r.status), passed: Number(r.passed), total: Number(r.total), language: String(r.language), at: String(r.created_at) });
  return { a: meta(x), b: meta(y), diff, stats: diffStats(diff) };
}

// ---------------- knowledge base ----------------
export interface KbHit { problemId: number; title: string; kind: string; label: string; snippet: string; score: number }

interface Doc { problemId: number; kind: string; label: string; text: string }
function docs(db: DatabaseSync): Doc[] {
  const out: Doc[] = [];
  for (const r of db.prepare('SELECT * FROM notes').all() as Row[]) {
    for (const [k, label] of [['initial_approach', 'Initial approach'], ['final_approach', 'Final approach'], ['insights', 'Insights'], ['mistakes', 'Mistakes'], ['alternatives', 'Alternatives'], ['time_complexity', 'Time complexity'], ['space_complexity', 'Space complexity']] as const) { const text = String(r[k] ?? '').trim(); if (text) out.push({ problemId: Number(r.problem_id), kind: 'note', label, text }); }
  }
  for (const r of db.prepare('SELECT problem_id, text, created_at FROM explanations').all() as Row[]) out.push({ problemId: Number(r.problem_id), kind: 'explanation', label: 'Why it works', text: String(r.text) });
  for (const r of db.prepare('SELECT problem_id, answers_json FROM coach_progress').all() as Row[]) for (const [step, text] of Object.entries(JSON.parse(String(r.answers_json)) as Record<string, string>)) if (text.trim()) out.push({ problemId: Number(r.problem_id), kind: 'coach', label: `Coach step: ${step}`, text });
  return out;
}

const tokens = (q: string) => q.toLowerCase().split(/[^a-z0-9+#]+/).filter((t) => t.length >= 2);

export function searchKb(db: DatabaseSync, q: string, limit = 30): KbHit[] {
  const toks = tokens(q); if (!toks.length) return [];
  const titles = new Map((db.prepare('SELECT id, title, topic, patterns FROM problems').all() as Row[]).map((r) => [Number(r.id), { title: String(r.title), extra: `${r.topic} ${r.patterns}`.toLowerCase() }]));
  const hits: KbHit[] = [];
  for (const d of docs(db)) {
    const low = d.text.toLowerCase(); const t = titles.get(d.problemId); if (!t) continue;
    let score = 0, first = -1;
    for (const tok of toks) { let i = low.indexOf(tok), n = 0; while (i >= 0 && n < 20) { if (first < 0 || i < first) first = i; n++; i = low.indexOf(tok, i + tok.length); } score += n; if (t.title.toLowerCase().includes(tok)) score += 3; if (t.extra.includes(tok)) score += 1; }
    const inText = toks.some((tok) => low.includes(tok));
    if (!inText && !toks.every((tok) => t.title.toLowerCase().includes(tok))) continue; // a title match alone only counts when every word matches
    const start = Math.max(0, (first < 0 ? 0 : first) - 40);
    hits.push({ problemId: d.problemId, title: t.title, kind: d.kind, label: d.label, snippet: (start > 0 ? '…' : '') + d.text.slice(start, start + 160).replace(/\s+/g, ' ') + (start + 160 < d.text.length ? '…' : ''), score });
  }
  return hits.sort((a, b) => b.score - a.score || a.problemId - b.problemId).slice(0, limit);
}

export interface KbEntry { problemId: number; title: string; topic: string; notes: number; explanations: number; coachAnswers: number; solved: boolean; lastTouched: string | null }
export function listKb(db: DatabaseSync): KbEntry[] {
  const by = new Map<number, KbEntry>(); const titles = new Map((db.prepare('SELECT id, title, topic FROM problems').all() as Row[]).map((r) => [Number(r.id), r]));
  const touch = (id: number): KbEntry | undefined => { const t = titles.get(id); if (!t) return undefined; return by.get(id) ?? (by.set(id, { problemId: id, title: String(t.title), topic: String(t.topic), notes: 0, explanations: 0, coachAnswers: 0, solved: false, lastTouched: null }), by.get(id)); };
  for (const d of docs(db)) { const e = touch(d.problemId); if (!e) continue; if (d.kind === 'note') e.notes++; else if (d.kind === 'explanation') e.explanations++; else e.coachAnswers++; }
  for (const r of db.prepare("SELECT DISTINCT problem_id FROM submissions WHERE kind='submit' AND status='ACCEPTED' AND mode='practice'").all() as Row[]) { const e = by.get(Number(r.problem_id)); if (e) e.solved = true; }
  for (const r of db.prepare('SELECT problem_id, MAX(updated_at) AS t FROM notes GROUP BY problem_id').all() as Row[]) { const e = by.get(Number(r.problem_id)); if (e) e.lastTouched = String(r.t); }
  return [...by.values()].sort((a, b) => (b.lastTouched ?? '').localeCompare(a.lastTouched ?? '') || a.problemId - b.problemId);
}
