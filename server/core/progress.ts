import type { DatabaseSync } from 'node:sqlite';
import { LANGUAGES, type Diagnostic, type Language, type RunResult } from '../../shared/types.ts';
import { addDays, applyRating, firstReview, localDate, type Rating, type ReviewState, type SchedulerConfig } from './scheduler.ts';

export type ProblemStatus = 'unseen' | 'attempted' | 'solved_independent' | 'solved_hints';

export interface ProblemRow {
  id: number; title: string; slug: string; url: string; difficulty: string; topic: string; patterns: string[];
  metadata: string; premium: boolean; position: number;
  status: ProblemStatus; bookmarked: boolean; runs: number; submits: number; acceptedSubmits: number;
  lastActivityAt: string | null; firstSolvedAt: string | null; secondsSpent: number;
  reviewDue: string | null; reviewStep: number | null;
  /** languages with an accepted practice submission, in LANGUAGES order */
  solvedIn: Language[];
}

const SUMMARY_SQL = `
SELECT p.*, COALESCE(st.bookmarked,0) AS bookmarked, COALESCE(st.seconds_spent,0) AS seconds_spent,
  COALESCE(s.runs,0) AS runs, COALESCE(s.submits,0) AS submits, COALESCE(s.acc,0) AS acc,
  COALESCE(s.acc_indep,0) AS acc_indep, COALESCE(s.acc_hint,0) AS acc_hint,
  s.last_at AS last_at, s.first_solved AS first_solved, s.solved_langs AS solved_langs, r.due_date AS review_due, r.step AS review_step
FROM problems p
LEFT JOIN problem_state st ON st.problem_id = p.id
LEFT JOIN (
  SELECT problem_id,
    SUM(kind='run') AS runs, SUM(kind='submit') AS submits,
    SUM(kind='submit' AND status='ACCEPTED') AS acc,
    SUM(kind='submit' AND status='ACCEPTED' AND used_hints=0 AND mode='practice') AS acc_indep,
    SUM(kind='submit' AND status='ACCEPTED' AND used_hints=1 AND mode='practice') AS acc_hint,
    MAX(created_at) AS last_at,
    MIN(CASE WHEN kind='submit' AND status='ACCEPTED' AND mode='practice' THEN created_at END) AS first_solved,
    GROUP_CONCAT(DISTINCT CASE WHEN kind='submit' AND status='ACCEPTED' AND mode='practice' THEN language END) AS solved_langs
  FROM submissions GROUP BY problem_id) s ON s.problem_id = p.id
LEFT JOIN reviews r ON r.problem_id = p.id`;

type Raw = Record<string, unknown>;
function toRow(r: Raw): ProblemRow {
  const indep = Number(r.acc_indep), hint = Number(r.acc_hint);
  const attempted = Number(r.runs) + Number(r.submits) > 0;
  return {
    id: Number(r.id), title: String(r.title), slug: String(r.slug), url: String(r.url), difficulty: String(r.difficulty), topic: String(r.topic),
    patterns: JSON.parse(String(r.patterns)) as string[], metadata: String(r.metadata), premium: !!r.premium, position: Number(r.position),
    status: indep > 0 ? 'solved_independent' : hint > 0 ? 'solved_hints' : attempted ? 'attempted' : 'unseen',
    bookmarked: !!r.bookmarked, runs: Number(r.runs), submits: Number(r.submits), acceptedSubmits: Number(r.acc),
    lastActivityAt: (r.last_at as string | null) ?? null, firstSolvedAt: (r.first_solved as string | null) ?? null, secondsSpent: Number(r.seconds_spent),
    solvedIn: LANGUAGES.filter((l) => String(r.solved_langs ?? '').split(',').includes(l)),
    reviewDue: (r.review_due as string | null) ?? null, reviewStep: r.review_step === null || r.review_step === undefined ? null : Number(r.review_step),
  };
}

export function listProblems(db: DatabaseSync): ProblemRow[] {
  return (db.prepare(`${SUMMARY_SQL} ORDER BY p.position`).all() as Raw[]).map(toRow);
}
export function getProblemRow(db: DatabaseSync, id: number): ProblemRow | undefined {
  const r = db.prepare(`${SUMMARY_SQL} WHERE p.id = ?`).get(id) as Raw | undefined;
  return r ? toRow(r) : undefined;
}

const now = (): string => new Date().toISOString();

export function touchProblem(db: DatabaseSync, id: number): void {
  db.prepare(`INSERT INTO problem_state(problem_id, first_opened_at, last_activity_at) VALUES(?,?,?)
    ON CONFLICT(problem_id) DO UPDATE SET first_opened_at = COALESCE(first_opened_at, excluded.first_opened_at), last_activity_at = excluded.last_activity_at`).run(id, now(), now());
}

export function setBookmark(db: DatabaseSync, id: number, value: boolean): void {
  db.prepare(`INSERT INTO problem_state(problem_id, bookmarked) VALUES(?,?) ON CONFLICT(problem_id) DO UPDATE SET bookmarked = excluded.bookmarked`).run(id, value ? 1 : 0);
}

export function addTime(db: DatabaseSync, id: number, seconds: number): void {
  const s = Math.max(0, Math.min(60, Math.round(seconds)));
  db.prepare(`INSERT INTO problem_state(problem_id, seconds_spent, last_activity_at) VALUES(?,?,?)
    ON CONFLICT(problem_id) DO UPDATE SET seconds_spent = seconds_spent + excluded.seconds_spent`).run(id, s, now());
}

export function saveDraft(db: DatabaseSync, id: number, language: Language, mode: string, code: string): void {
  db.prepare(`INSERT INTO drafts(problem_id, language, mode, code, updated_at) VALUES(?,?,?,?,?)
    ON CONFLICT(problem_id, language, mode) DO UPDATE SET code = excluded.code, updated_at = excluded.updated_at`).run(id, language, mode, code, now());
}
export function getDrafts(db: DatabaseSync, id: number): { language: Language; mode: string; code: string; updatedAt: string }[] {
  return (db.prepare('SELECT language, mode, code, updated_at FROM drafts WHERE problem_id = ?').all(id) as Raw[]).map((r) => ({
    language: r.language as Language, mode: String(r.mode), code: String(r.code), updatedAt: String(r.updated_at),
  }));
}

/** Large inputs/outputs are cut down before storing so the history stays small. */
function slim(v: unknown, max = 600): unknown {
  const s = JSON.stringify(v);
  if (s === undefined || s.length <= max) return v;
  return `${s.slice(0, max)}… (${s.length} chars, truncated)`;
}

export function recordSubmission(db: DatabaseSync, args: {
  problemId: number; kind: 'run' | 'submit'; mode: 'practice' | 'review'; language: Language; code: string; usedHints: boolean; result: RunResult;
}): number {
  const { result } = args;
  const results = result.results.map((t) => ({ ...t, input: slim(t.input), expected: slim(t.expected), actual: slim(t.actual) }));
  const r = db.prepare(`INSERT INTO submissions(problem_id,kind,mode,language,code,status,passed,total,measured_ms,wall_ms,used_hints,results_json,diagnostics_json,message,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    args.problemId, args.kind, args.mode, args.language, args.code, result.status, result.passed, result.total, result.totalDurationMs ?? null, result.wallMs,
    args.usedHints ? 1 : 0, JSON.stringify(results), JSON.stringify(result.diagnostics), result.message ?? null, now());
  touchProblem(db, args.problemId);
  return Number(r.lastInsertRowid);
}

export interface SubmissionSummary {
  id: number; kind: string; mode: string; language: string; status: string; passed: number; total: number;
  measuredMs: number | null; usedHints: boolean; createdAt: string;
}
export function listSubmissions(db: DatabaseSync, problemId: number, opts: { mode?: string; limit?: number } = {}): SubmissionSummary[] {
  const rows = db.prepare(`SELECT id,kind,mode,language,status,passed,total,measured_ms,used_hints,created_at FROM submissions
    WHERE problem_id = ? ${opts.mode ? 'AND mode = ?' : ''} ORDER BY id DESC LIMIT ?`).all(...(opts.mode ? [problemId, opts.mode, opts.limit ?? 50] : [problemId, opts.limit ?? 50])) as Raw[];
  return rows.map((r) => ({
    id: Number(r.id), kind: String(r.kind), mode: String(r.mode), language: String(r.language), status: String(r.status), passed: Number(r.passed), total: Number(r.total),
    measuredMs: r.measured_ms === null ? null : Number(r.measured_ms), usedHints: !!r.used_hints, createdAt: String(r.created_at),
  }));
}
export function getSubmission(db: DatabaseSync, id: number): (SubmissionSummary & { code: string; results: unknown; diagnostics: Diagnostic[]; message: string | null; problemId: number }) | undefined {
  const r = db.prepare('SELECT * FROM submissions WHERE id = ?').get(id) as Raw | undefined;
  if (!r) return undefined;
  return {
    id: Number(r.id), problemId: Number(r.problem_id), kind: String(r.kind), mode: String(r.mode), language: String(r.language), status: String(r.status),
    passed: Number(r.passed), total: Number(r.total), measuredMs: r.measured_ms === null ? null : Number(r.measured_ms), usedHints: !!r.used_hints,
    createdAt: String(r.created_at), code: String(r.code), results: JSON.parse(String(r.results_json ?? '[]')), diagnostics: JSON.parse(String(r.diagnostics_json ?? '[]')) as Diagnostic[],
    message: (r.message as string | null) ?? null,
  };
}

// ---------- reviews ----------
export interface ReviewRow { problemId: number; dueDate: string; step: number; ease: number; lapses: number; intervalDays: number; lastReviewedAt: string | null }
const toReview = (r: Raw): ReviewRow => ({
  problemId: Number(r.problem_id), dueDate: String(r.due_date), step: Number(r.step), ease: Number(r.ease), lapses: Number(r.lapses),
  intervalDays: Number(r.interval_days), lastReviewedAt: (r.last_reviewed_at as string | null) ?? null,
});
export function getReview(db: DatabaseSync, id: number): ReviewRow | undefined {
  const r = db.prepare('SELECT * FROM reviews WHERE problem_id = ?').get(id) as Raw | undefined;
  return r ? toReview(r) : undefined;
}
export function dueReviews(db: DatabaseSync, today = localDate()): ReviewRow[] {
  return (db.prepare('SELECT * FROM reviews WHERE due_date <= ? ORDER BY due_date, problem_id').all(today) as Raw[]).map(toReview);
}

/** Called after an ACCEPTED practice submission: enrolls the problem in the review schedule once. */
export function ensureReviewScheduled(db: DatabaseSync, problemId: number, cfg: SchedulerConfig, today = localDate()): boolean {
  if (getReview(db, problemId)) return false;
  const s = firstReview(cfg);
  db.prepare('INSERT INTO reviews(problem_id, due_date, step, ease, lapses, interval_days) VALUES(?,?,?,?,?,?)').run(problemId, addDays(today, s.intervalDays), s.step, s.ease, s.lapses, s.intervalDays);
  return true;
}

export function rateReview(db: DatabaseSync, problemId: number, rating: Rating, cfg: SchedulerConfig, today = localDate()): ReviewRow {
  const cur = getReview(db, problemId);
  if (!cur) throw new HttpError(404, 'This problem is not in the review schedule yet (solve it first).');
  const state: ReviewState = { step: cur.step, ease: cur.ease, lapses: cur.lapses, intervalDays: cur.intervalDays };
  const next = applyRating(state, rating, cfg);
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE reviews SET due_date=?, step=?, ease=?, lapses=?, interval_days=?, last_reviewed_at=? WHERE problem_id=?')
      .run(addDays(today, next.intervalDays), next.step, next.ease, next.lapses, next.intervalDays, now(), problemId);
    db.prepare('INSERT INTO review_log(problem_id, reviewed_at, rating, interval_days, step) VALUES(?,?,?,?,?)').run(problemId, now(), rating, next.intervalDays, next.step);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return getReview(db, problemId)!;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

// ---------- notes ----------
export const NOTE_FIELDS = ['initial_approach', 'final_approach', 'insights', 'mistakes', 'time_complexity', 'space_complexity', 'alternatives'] as const;
export type Notes = Record<(typeof NOTE_FIELDS)[number], string>;
export function getNotes(db: DatabaseSync, id: number): Notes & { updatedAt: string | null } {
  const r = db.prepare('SELECT * FROM notes WHERE problem_id = ?').get(id) as Raw | undefined;
  const out = { updatedAt: r ? String(r.updated_at) : null } as Notes & { updatedAt: string | null };
  for (const f of NOTE_FIELDS) out[f] = r ? String(r[f]) : '';
  return out;
}
export function saveNotes(db: DatabaseSync, id: number, notes: Partial<Notes>): void {
  const cur = getNotes(db, id);
  const merged = { ...cur, ...Object.fromEntries(NOTE_FIELDS.filter((f) => typeof notes[f] === 'string').map((f) => [f, notes[f]])) } as Notes;
  db.prepare(`INSERT INTO notes(problem_id, ${NOTE_FIELDS.join(',')}, updated_at) VALUES(?, ${NOTE_FIELDS.map(() => '?').join(',')}, ?)
    ON CONFLICT(problem_id) DO UPDATE SET ${NOTE_FIELDS.map((f) => `${f}=excluded.${f}`).join(',')}, updated_at=excluded.updated_at`).run(id, ...NOTE_FIELDS.map((f) => merged[f]), now());
}
