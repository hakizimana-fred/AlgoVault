import type { DatabaseSync } from 'node:sqlite';
import type { Finding } from '../../shared/types.ts';
import { HttpError } from '../core/progress.ts';

const now = () => new Date().toISOString();

export function logEvent(db: DatabaseSync, kind: string, problemId: number | null, detail: unknown = null): void {
  db.prepare('INSERT INTO learn_events(kind, problem_id, detail, at) VALUES(?,?,?,?)').run(kind, problemId, detail === null ? null : JSON.stringify(detail), now());
}

export function saveFindings(db: DatabaseSync, submissionId: number, findings: Finding[]): void {
  const ins = db.prepare('INSERT OR REPLACE INTO submission_findings(submission_id, rule, category, kind, confidence, symptom) VALUES(?,?,?,?,?,?)');
  db.exec('BEGIN');
  try { for (const f of findings) ins.run(submissionId, f.rule, f.category, f.kind, f.confidence, f.symptom); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export interface CoachProgress { maxLevel: number; answers: Record<string, string>; revealed: string[]; updatedAt: string | null }

export function getCoachProgress(db: DatabaseSync, problemId: number): CoachProgress {
  const r = db.prepare('SELECT * FROM coach_progress WHERE problem_id = ?').get(problemId) as Record<string, unknown> | undefined;
  if (!r) return { maxLevel: 0, answers: {}, revealed: [], updatedAt: null };
  return { maxLevel: Number(r.max_level), answers: JSON.parse(String(r.answers_json)) as Record<string, string>, revealed: JSON.parse(String(r.revealed_json)) as string[], updatedAt: String(r.updated_at) };
}

function write(db: DatabaseSync, problemId: number, p: CoachProgress): void {
  db.prepare(`INSERT INTO coach_progress(problem_id, max_level, answers_json, revealed_json, updated_at) VALUES(?,?,?,?,?)
    ON CONFLICT(problem_id) DO UPDATE SET max_level=excluded.max_level, answers_json=excluded.answers_json, revealed_json=excluded.revealed_json, updated_at=excluded.updated_at`)
    .run(problemId, p.maxLevel, JSON.stringify(p.answers), JSON.stringify(p.revealed), now());
}

/** Assistance can only be raised one level at a time, so a learner never jumps straight to the full explanation by accident. */
export function raiseLevel(db: DatabaseSync, problemId: number, level: number): CoachProgress {
  if (!Number.isInteger(level) || level < 0 || level > 3) throw new HttpError(400, 'level must be 0..3');
  const p = getCoachProgress(db, problemId);
  if (level > p.maxLevel + 1) throw new HttpError(409, `Assistance goes up one level at a time (currently ${p.maxLevel}).`);
  if (level > p.maxLevel) { p.maxLevel = level; write(db, problemId, p); logEvent(db, 'coach_level', problemId, { level }); }
  return p;
}

export function saveAnswer(db: DatabaseSync, problemId: number, step: string, answer: string): CoachProgress {
  const p = getCoachProgress(db, problemId);
  p.answers[step] = answer.slice(0, 4000);
  write(db, problemId, p);
  return p;
}

export const MIN_ANSWER_CHARS = 12;
export function markRevealed(db: DatabaseSync, problemId: number, step: string): CoachProgress {
  const p = getCoachProgress(db, problemId);
  if ((p.answers[step] ?? '').trim().length < MIN_ANSWER_CHARS) throw new HttpError(409, 'Write your own answer to this step first; the reference answer is for comparing, not for copying.');
  if (!p.revealed.includes(step)) { p.revealed.push(step); write(db, problemId, p); logEvent(db, 'reference_shown', problemId, { step }); }
  return p;
}
