import type { DatabaseSync } from 'node:sqlite';
import { ITEMS, PATTERNS, detectPatterns, gradePatterns, guidedOptions, type Grade, type ModeId, type PatternItem } from '../../shared/patterns.ts';
import { HttpError } from '../core/progress.ts';

export interface Attempt { itemId: string; mode: ModeId; correct: boolean; chosen: string[]; at: number }

const acc = (xs: Attempt[]) => (xs.length ? xs.filter((a) => a.correct).length / xs.length : 0.5);

/** Picks the next item and says why. Unseen items first (weakest pattern first), then items answered wrongly, then the stalest. */
export function pickNext(attempts: Attempt[], mode: ModeId, exclude?: string): { item: PatternItem; reason: string } {
  const here = attempts.filter((a) => a.mode === mode);
  const seen = new Set(here.map((a) => a.itemId));
  const patternAcc = (pid: string) => acc(attempts.filter((a) => ITEMS.find((i) => i.id === a.itemId)?.primary === pid));
  const pool = ITEMS.filter((i) => i.id !== exclude);
  const unseen = pool.filter((i) => !seen.has(i.id)).sort((a, b) => patternAcc(a.primary) - patternAcc(b.primary));
  if (unseen.length) {
    const it = unseen[0]!; const a = attempts.filter((x) => ITEMS.find((i) => i.id === x.itemId)?.primary === it.primary);
    return { item: it, reason: a.length >= 2 && acc(a) < 0.6 ? 'A new problem on a pattern you have been missing.' : `New problem (${pool.length - unseen.length} of ${pool.length} seen in ${mode} mode).` };
  }
  const lastBy = new Map<string, Attempt>(); for (const a of here) { const p = lastBy.get(a.itemId); if (!p || a.at > p.at) lastBy.set(a.itemId, a); }
  const wrong = pool.filter((i) => lastBy.get(i.id)?.correct === false).sort((a, b) => lastBy.get(a.id)!.at - lastBy.get(b.id)!.at);
  if (wrong.length) return { item: wrong[0]!, reason: 'You missed this one last time. Try it again.' };
  const stale = [...pool].sort((a, b) => (lastBy.get(a.id)?.at ?? 0) - (lastBy.get(b.id)?.at ?? 0))[0]!;
  return { item: stale, reason: 'You have answered every problem correctly in this mode; this is the one you saw longest ago.' };
}

export function recommendedMode(attempts: Attempt[]): { mode: ModeId; reason: string } {
  const stat = (m: ModeId) => { const x = attempts.filter((a) => a.mode === m); return { n: x.length, a: acc(x) }; };
  const g = stat('guided'), o = stat('open');
  if (g.n < 5 || g.a < 0.7) return { mode: 'guided', reason: g.n < 5 ? 'Start with guided problems.' : `Guided accuracy is ${(g.a * 100).toFixed(0)}%; aim for 70% over at least 5 problems before removing the options.` };
  if (o.n < 5 || o.a < 0.7) return { mode: 'open', reason: 'Guided mode is going well. Try open mode without hints.' };
  return { mode: 'blind', reason: 'Open mode is going well. Blind mode removes the title and the options.' };
}

export interface PatternStats { perPattern: { pattern: string; name: string; attempts: number; correct: number; enough: boolean }[]; confusions: { chose: string; instead: string; count: number }[]; total: number }
export function patternStats(attempts: Attempt[]): PatternStats {
  const perPattern = PATTERNS.map((p) => { const xs = attempts.filter((a) => ITEMS.find((i) => i.id === a.itemId)?.primary === p.id); return { pattern: p.id, name: p.name, attempts: xs.length, correct: xs.filter((a) => a.correct).length, enough: xs.length >= 3 }; });
  const conf = new Map<string, number>();
  for (const a of attempts) { if (a.correct) continue; const it = ITEMS.find((i) => i.id === a.itemId); if (!it) continue; for (const c of a.chosen) if (c !== it.primary) conf.set(`${c}|${it.primary}`, (conf.get(`${c}|${it.primary}`) ?? 0) + 1); }
  return { perPattern, total: attempts.length, confusions: [...conf].map(([k, count]) => { const [chose, instead] = k.split('|'); return { chose: chose!, instead: instead!, count }; }).filter((c) => c.count >= 2).sort((a, b) => b.count - a.count).slice(0, 5) };
}

export function loadAttempts(db: DatabaseSync): Attempt[] {
  return (db.prepare('SELECT item_id, mode, correct, chosen_json, created_at FROM pattern_attempts ORDER BY id').all() as Record<string, unknown>[]).map((r) => ({ itemId: String(r.item_id), mode: String(r.mode) as ModeId, correct: !!r.correct, chosen: JSON.parse(String(r.chosen_json)) as string[], at: Date.parse(String(r.created_at)) }));
}

export interface AnswerBody { mode?: string; straightforward?: string; chosen?: string[]; text?: string; reasoning?: string }
export function recordAnswer(db: DatabaseSync, itemId: string, b: AnswerBody): { id: number; grade: Grade; detected?: string[]; item: PatternItem } {
  const item = ITEMS.find((i) => i.id === itemId); if (!item) throw new HttpError(404, 'Unknown problem');
  const mode = b.mode as ModeId; if (!['guided', 'open', 'blind'].includes(mode)) throw new HttpError(400, 'mode must be guided, open or blind');
  const straightforward = String(b.straightforward ?? '').trim(), reasoning = String(b.reasoning ?? '').trim();
  if (straightforward.length < 10) throw new HttpError(400, 'First describe the straightforward solution and what it costs (a sentence or two).');
  if (reasoning.length < 10) throw new HttpError(400, 'Explain why your pattern fits (a sentence or two).');
  let chosen: string[]; let detected: string[] | undefined;
  if (mode === 'blind') { detected = detectPatterns(String(b.text ?? '')); chosen = detected; if (!String(b.text ?? '').trim()) throw new HttpError(400, 'Name the technique you would use.'); }
  else { chosen = Array.isArray(b.chosen) ? b.chosen.map(String) : []; if (!chosen.length) throw new HttpError(400, 'Pick at least one pattern.'); if (chosen.some((c) => !PATTERNS.some((p) => p.id === c))) throw new HttpError(400, 'Unknown pattern'); if (mode === 'guided' && chosen.some((c) => !guidedOptions(item).includes(c))) throw new HttpError(400, 'Pick from the options offered.'); }
  const grade = gradePatterns(item, chosen);
  const r = db.prepare('INSERT INTO pattern_attempts(item_id, mode, chosen_json, correct, straightforward, reasoning, text, self_graded, created_at) VALUES(?,?,?,?,?,?,?,0,?)').run(itemId, mode, JSON.stringify(chosen), grade.correct ? 1 : 0, straightforward.slice(0, 2000), reasoning.slice(0, 2000), String(b.text ?? '').slice(0, 1000), new Date().toISOString());
  return { id: Number(r.lastInsertRowid), grade, detected, item };
}
