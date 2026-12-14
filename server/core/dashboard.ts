import type { DatabaseSync } from 'node:sqlite';
import { LANGUAGES, TOPICS, type Language } from '../../shared/types.ts';
import { getContent } from './catalog.ts';
import { dueReviews, listProblems, type ProblemRow } from './progress.ts';
import { addDays, localDate } from './scheduler.ts';

export interface Dashboard {
  total: number; withTests: number; attempted: number; solvedIndependent: number; solvedHints: number; solvedUnique: number;
  reviewsDue: number; streak: { current: number; longest: number; activeToday: boolean };
  recent: { id: number; problemId: number; title: string; kind: string; status: string; passed: number; total: number; createdAt: string }[];
  topics: { topic: string; total: number; attempted: number; solved: number; independent: number }[];
  weakTopics: { topic: string; submits: number; acceptedRate: number; hintSolves: number; solved: number }[];
  next: { problemId: number; title: string; reason: string } | null;
  totalSeconds: number;
  /** problems solved per language, and how many solved ones still lack a Python solution */
  languages: { counts: Record<Language, number>; pythonTodo: number };
}

/** Days with at least one submission or review count towards the streak (local time). */
export function activityDays(db: DatabaseSync): string[] {
  const rows = db.prepare(`SELECT created_at AS t FROM submissions UNION ALL SELECT reviewed_at FROM review_log`).all() as { t: string }[];
  return [...new Set(rows.map((r) => localDate(new Date(r.t))))].sort();
}

export function computeStreak(days: string[], today: string): { current: number; longest: number; activeToday: boolean } {
  const set = new Set(days);
  const activeToday = set.has(today);
  let current = 0;
  let cursor = activeToday ? today : addDays(today, -1);
  while (set.has(cursor)) { current++; cursor = addDays(cursor, -1); }
  let longest = 0, run = 0, prev = '';
  for (const d of days) { run = prev && addDays(prev, 1) === d ? run + 1 : 1; longest = Math.max(longest, run); prev = d; }
  return { current, longest, activeToday };
}

export function recommendNext(problems: ProblemRow[], hasTests: (id: number) => boolean, dueIds: number[]): Dashboard['next'] {
  const byId = new Map(problems.map((p) => [p.id, p]));
  const due = dueIds.map((id) => byId.get(id)).find((p) => p && hasTests(p.id));
  if (due) return { problemId: due.id, title: due.title, reason: 'Review due' };
  const inProgress = problems.filter((p) => p.status === 'attempted' && hasTests(p.id)).sort((a, b) => (b.lastActivityAt ?? '').localeCompare(a.lastActivityAt ?? ''))[0];
  if (inProgress) return { problemId: inProgress.id, title: inProgress.title, reason: 'Unfinished attempt' };
  // Otherwise: the first unsolved problem (curriculum order) in the topic with the lowest completion ratio so far.
  const ratio = new Map<string, number>();
  for (const t of TOPICS) {
    const ps = problems.filter((p) => p.topic === t && hasTests(p.id));
    if (ps.length) ratio.set(t, ps.filter((p) => p.status.startsWith('solved')).length / ps.length);
  }
  const candidates = [...ratio.entries()].filter(([t]) => problems.some((p) => p.topic === t && p.status === 'unseen' && hasTests(p.id)));
  if (!candidates.length) return null;
  const order = (t: string) => TOPICS.indexOf(t as (typeof TOPICS)[number]);
  candidates.sort((a, b) => a[1] - b[1] || order(a[0]) - order(b[0]));
  const topic = candidates[0]![0];
  const pick = problems.find((p) => p.topic === topic && p.status === 'unseen' && hasTests(p.id))!;
  return { problemId: pick.id, title: pick.title, reason: `Next in ${topic}` };
}

export function buildDashboard(db: DatabaseSync, today = localDate()): Dashboard {
  const problems = listProblems(db);
  const hasTests = (id: number) => !!getContent(id);
  const due = dueReviews(db, today);
  const solved = problems.filter((p) => p.status === 'solved_independent' || p.status === 'solved_hints');
  const topics = TOPICS.map((topic) => {
    const ps = problems.filter((p) => p.topic === topic);
    return { topic, total: ps.length, attempted: ps.filter((p) => p.status !== 'unseen').length, solved: ps.filter((p) => p.status.startsWith('solved')).length, independent: ps.filter((p) => p.status === 'solved_independent').length };
  });
  const sub = db.prepare(`SELECT p.topic AS topic, COUNT(*) AS submits, SUM(s.status='ACCEPTED') AS acc FROM submissions s JOIN problems p ON p.id = s.problem_id
    WHERE s.kind='submit' AND s.mode='practice' GROUP BY p.topic`).all() as { topic: string; submits: number; acc: number }[];
  const weakTopics = sub.filter((s) => s.submits >= 3).map((s) => {
    const ps = problems.filter((p) => p.topic === s.topic);
    return { topic: s.topic, submits: s.submits, acceptedRate: s.acc / s.submits, hintSolves: ps.filter((p) => p.status === 'solved_hints').length, solved: ps.filter((p) => p.status.startsWith('solved')).length };
  }).sort((a, b) => a.acceptedRate - b.acceptedRate || b.hintSolves - a.hintSolves).slice(0, 5);
  const recent = (db.prepare(`SELECT s.id, s.problem_id, p.title, s.kind, s.status, s.passed, s.total, s.created_at FROM submissions s JOIN problems p ON p.id = s.problem_id ORDER BY s.id DESC LIMIT 10`).all() as Record<string, unknown>[])
    .map((r) => ({ id: Number(r.id), problemId: Number(r.problem_id), title: String(r.title), kind: String(r.kind), status: String(r.status), passed: Number(r.passed), total: Number(r.total), createdAt: String(r.created_at) }));
  return {
    total: problems.length, withTests: problems.filter((p) => hasTests(p.id)).length, attempted: problems.filter((p) => p.status !== 'unseen').length,
    solvedIndependent: problems.filter((p) => p.status === 'solved_independent').length, solvedHints: problems.filter((p) => p.status === 'solved_hints').length, solvedUnique: solved.length,
    reviewsDue: due.length, streak: computeStreak(activityDays(db), today), recent, topics, weakTopics,
    next: recommendNext(problems, hasTests, due.map((d) => d.problemId)), totalSeconds: problems.reduce((s, p) => s + p.secondsSpent, 0),
    languages: {
      counts: Object.fromEntries(LANGUAGES.map((l) => [l, problems.filter((p) => p.solvedIn.includes(l)).length])) as Record<Language, number>,
      pythonTodo: problems.filter((p) => p.solvedIn.length > 0 && !p.solvedIn.includes('python')).length,
    },
  };
}
