// Persistence for the progressive hint state machine. The rules themselves live in shared/ai.ts (decideHint).
import type { DatabaseSync } from 'node:sqlite';
import { type HintState } from '../../shared/ai.ts';

const now = () => new Date().toISOString();

export function getHintState(db: DatabaseSync, problemId: number): HintState {
  const r = db.prepare('SELECT * FROM ai_hint_state WHERE problem_id = ?').get(problemId) as Record<string, unknown> | undefined;
  if (!r) return { hintsRequested: 0, maxLevel: 0, fullSolution: false, strictPaused: false, approach: '', firstHintAt: null };
  return { hintsRequested: Number(r.hints_requested), maxLevel: Number(r.max_level), fullSolution: !!r.full_solution, strictPaused: !!r.strict_paused, approach: String(r.approach), firstHintAt: (r.first_hint_at as string | null) ?? null };
}

function write(db: DatabaseSync, problemId: number, s: HintState): void {
  db.prepare(`INSERT INTO ai_hint_state(problem_id, hints_requested, max_level, full_solution, strict_paused, approach, first_hint_at, updated_at) VALUES(?,?,?,?,?,?,?,?)
    ON CONFLICT(problem_id) DO UPDATE SET hints_requested=excluded.hints_requested, max_level=excluded.max_level, full_solution=excluded.full_solution, strict_paused=excluded.strict_paused, approach=excluded.approach, first_hint_at=excluded.first_hint_at, updated_at=excluded.updated_at`)
    .run(problemId, s.hintsRequested, s.maxLevel, s.fullSolution ? 1 : 0, s.strictPaused ? 1 : 0, s.approach, s.firstHintAt, now());
}

/** Called once a hint was actually delivered (not when it was merely requested), so a failed generation costs the learner nothing. */
export function recordHintDelivered(db: DatabaseSync, problemId: number, level: number): HintState {
  const s = getHintState(db, problemId);
  s.hintsRequested += 1; s.firstHintAt ??= now();
  if (level !== 7) s.maxLevel = Math.max(s.maxLevel, level); // level 7 reviews the learner's own code; it is not a step up the ladder
  if (level === 6) s.fullSolution = true;
  write(db, problemId, s);
  db.prepare('INSERT INTO ai_hint_log(problem_id, level, at) VALUES(?,?,?)').run(problemId, level, now());
  return s;
}

export function setApproach(db: DatabaseSync, problemId: number, text: string): HintState {
  const s = getHintState(db, problemId); s.approach = text.slice(0, 2000); write(db, problemId, s); return s;
}
export function setStrictPaused(db: DatabaseSync, problemId: number, paused: boolean): HintState {
  const s = getHintState(db, problemId); s.strictPaused = paused; write(db, problemId, s); return s;
}
/** True once any AI hint was delivered for this problem: a later accepted solution counts as "solved with hints", like Coach help. */
export const aiHintUsed = (db: DatabaseSync, problemId: number): boolean => getHintState(db, problemId).hintsRequested > 0;
