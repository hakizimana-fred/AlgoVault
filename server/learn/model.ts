// Learner model: skills, evidence, mastery states, weakness analysis and recommendations.
// Everything here is a pure function of recorded evidence (no database, no clock except the `now` argument, no AI),
// so every conclusion can be explained and unit-tested. Thresholds are constants at the top, not hidden in code.

export const SKILLS = [
  'array traversal', 'hash-map operations', 'pointer manipulation', 'binary search boundaries', 'recursion', 'tree traversal',
  'graph traversal', 'complexity analysis', 'dynamic programming', 'edge-case reasoning', 'debugging',
] as const;
export type Skill = (typeof SKILLS)[number];
export type MasteryState = 'Unknown' | 'Learning' | 'Developing' | 'Proficient' | 'Mastered';
export const STATE_ORDER: MasteryState[] = ['Unknown', 'Learning', 'Developing', 'Proficient', 'Mastered'];

export const T = {
  minEvidence: 0.5, // below this total weight a skill is Unknown
  fewEvidence: 2, // below this we call it Learning regardless of success (not enough data to say more)
  developing: 0.45, proficient: 0.7, mastered: 0.85, // weighted success-rate cut-offs
  masteredEvidence: 6, masteredIndependentHard: 2,
  halfLifeDays: 60, // older evidence counts less
  weaknessWindowDays: 45, weaknessMinNegatives: 3, weaknessMaxRate: 0.5,
  categoryMinSubmissions: 3, categoryMinProblems: 2,
} as const;

// ---------- evidence ----------
export type Source = 'problem' | 'review' | 'complexity' | 'diagnostic' | 'lab';
export interface Evidence {
  skill: Skill; /** 0 = failed .. 1 = succeeded independently */ value: number; weight: number; at: number; source: Source;
  independent: boolean; /** difficulty of the underlying problem, when there is one */ difficulty?: 'Easy' | 'Medium' | 'Hard'; problemId?: number; note: string;
}

export interface ProblemInfo { id: number; title: string; difficulty: 'Easy' | 'Medium' | 'Hard'; topic: string; patterns: string[]; solved: boolean; hasTests: boolean; status: string; lastActivityAt: string | null }
export interface SubmissionInfo { id: number; problemId: number; kind: string; mode: string; status: string; usedHints: boolean; at: number }
export interface FindingInfo { submissionId: number; problemId: number; category: string; kind: string; confidence: string; rule: string; at: number }
export interface ReviewInfo { problemId: number; rating: 'again' | 'hard' | 'good' | 'easy'; at: number; intervalDays: number }
export interface ComplexityInfo { kind: 'exercise' | 'prediction'; id: string; correct: boolean; at: number }
export interface LabInfo { skill: Skill; value: number; at: number; note: string; weight?: number }
export interface DiagnosticInfo { skill: Skill; correct: boolean; at: number; stage: number }

const TOPIC_SKILLS: Record<string, Skill[]> = {
  'Arrays and Hashing': ['array traversal', 'hash-map operations'],
  'Two Pointers': ['pointer manipulation', 'array traversal'],
  'Sliding Window': ['pointer manipulation', 'array traversal'],
  'Stacks and Queues': ['array traversal'],
  'Binary Search': ['binary search boundaries'],
  'Linked Lists': ['pointer manipulation'],
  'Trees and Binary Search Trees': ['tree traversal', 'recursion'],
  'Heaps and Priority Queues': ['complexity analysis'],
  Backtracking: ['recursion'],
  Tries: ['tree traversal'],
  Graphs: ['graph traversal'],
  'Intervals and Greedy Algorithms': ['edge-case reasoning', 'array traversal'],
  'Dynamic Programming': ['dynamic programming', 'recursion'],
  'Bit Manipulation and Math': ['edge-case reasoning'],
  'Advanced Mixed Problems': ['complexity analysis', 'edge-case reasoning'],
};
/** Skills a problem exercises: [primary..., secondary...]. The first listed is primary (weight 1), others 0.5. */
export function skillsOfProblem(p: Pick<ProblemInfo, 'topic' | 'patterns'>): Skill[] {
  const out = new Set<Skill>(TOPIC_SKILLS[p.topic] ?? []);
  for (const pat of p.patterns.map((x) => x.toLowerCase())) {
    if (pat.includes('binary search')) out.add('binary search boundaries');
    if (/\b(dfs|bfs)\b/.test(pat) && p.topic.startsWith('Graphs')) out.add('graph traversal');
    if (/\bdp\b|knapsack|memo/.test(pat)) out.add('dynamic programming');
    if (pat.includes('hash')) out.add('hash-map operations');
    if (pat.includes('pointer') || pat.includes('window')) out.add('pointer manipulation');
  }
  return [...out];
}

/** Detective categories -> the skill they indicate trouble with. */
export const CATEGORY_SKILL: Record<string, Skill> = {
  'binary search boundaries': 'binary search boundaries', 'hash-map operations': 'hash-map operations', recursion: 'recursion',
  'pointer manipulation': 'pointer manipulation', 'complexity analysis': 'complexity analysis', 'space complexity': 'complexity analysis',
  'dynamic programming': 'dynamic programming', 'loop boundaries': 'edge-case reasoning', 'off-by-one': 'edge-case reasoning',
  'edge-case reasoning': 'edge-case reasoning', 'invalid assumptions': 'edge-case reasoning', 'return values': 'edge-case reasoning', debugging: 'debugging',
};

const DIFF_W = { Easy: 1, Medium: 1.5, Hard: 2 } as const;
const DAY = 86_400_000;
const NOT_ALGORITHMIC = new Set(['COMPILE_ERROR', 'INTERNAL_ERROR']);

export interface ProblemOutcome { problemId: number; outcome: 'solved-independent' | 'solved-after-failures' | 'solved-with-hints' | 'failing' | 'insufficient'; value: number; at: number; algoFailures: number; usedHints: boolean }

/** One summary per problem, from its practice submissions. Infrastructure and compile errors never count as failures. */
export function problemOutcomes(subs: SubmissionInfo[]): ProblemOutcome[] {
  const byProblem = new Map<number, SubmissionInfo[]>();
  for (const s of subs) if (s.kind === 'submit' && s.mode === 'practice' && s.status !== 'INTERNAL_ERROR') (byProblem.get(s.problemId) ?? byProblem.set(s.problemId, []).get(s.problemId)!).push(s);
  const out: ProblemOutcome[] = [];
  for (const [problemId, list] of byProblem) {
    list.sort((a, b) => a.at - b.at || a.id - b.id);
    const acc = list.findIndex((s) => s.status === 'ACCEPTED');
    const before = acc >= 0 ? list.slice(0, acc) : list;
    const algoFailures = before.filter((s) => !NOT_ALGORITHMIC.has(s.status)).length;
    if (acc >= 0) {
      const hints = list[acc]!.usedHints;
      if (hints) out.push({ problemId, outcome: 'solved-with-hints', value: 0.55, at: list[acc]!.at, algoFailures, usedHints: true });
      else if (algoFailures === 0) out.push({ problemId, outcome: 'solved-independent', value: 1, at: list[acc]!.at, algoFailures, usedHints: false });
      else out.push({ problemId, outcome: 'solved-after-failures', value: algoFailures <= 2 ? 0.85 : 0.7, at: list[acc]!.at, algoFailures, usedHints: false });
    } else if (algoFailures >= 2) out.push({ problemId, outcome: 'failing', value: 0.1, at: list[list.length - 1]!.at, algoFailures, usedHints: list.some((s) => s.usedHints) });
    else out.push({ problemId, outcome: 'insufficient', value: 0, at: list[list.length - 1]!.at, algoFailures, usedHints: false }); // one failed submit is not evidence of anything
  }
  return out;
}

export interface EvidenceInput {
  problems: ProblemInfo[]; submissions: SubmissionInfo[]; reviews: ReviewInfo[]; complexity: ComplexityInfo[]; diagnostic: DiagnosticInfo[]; labs?: LabInfo[];
}

export function collectEvidence(inp: EvidenceInput): Evidence[] {
  const ev: Evidence[] = []; const pById = new Map(inp.problems.map((p) => [p.id, p]));
  for (const o of problemOutcomes(inp.submissions)) {
    const p = pById.get(o.problemId); if (!p || o.outcome === 'insufficient') continue;
    const skills = skillsOfProblem(p);
    skills.forEach((skill, i) => ev.push({ skill, value: o.value, weight: DIFF_W[p.difficulty] * (i === 0 ? 1 : 0.5), at: o.at, source: 'problem', independent: o.outcome === 'solved-independent' || o.outcome === 'solved-after-failures', difficulty: p.difficulty, problemId: p.id, note: `${p.title}: ${o.outcome.replaceAll('-', ' ')}` }));
    if (o.algoFailures >= 1) ev.push({ skill: 'debugging', value: o.outcome === 'failing' ? 0.1 : o.outcome === 'solved-with-hints' ? 0.55 : 0.9, weight: 0.5, at: o.at, source: 'problem', independent: o.outcome !== 'solved-with-hints', problemId: p.id, difficulty: p.difficulty, note: `${p.title}: ${o.algoFailures} failed submit(s), then ${o.outcome === 'failing' ? 'not yet solved' : 'solved'}` });
  }
  for (const r of inp.reviews) {
    const p = pById.get(r.problemId); if (!p) continue;
    const v = { again: 0.2, hard: 0.6, good: 0.95, easy: 1 }[r.rating];
    skillsOfProblem(p).forEach((skill, i) => ev.push({ skill, value: v, weight: i === 0 ? 1 : 0.5, at: r.at, source: 'review', independent: r.rating === 'good' || r.rating === 'easy', difficulty: p.difficulty, problemId: p.id, note: `Review of ${p.title}: ${r.rating}` }));
  }
  for (const c of inp.complexity) ev.push({ skill: 'complexity analysis', value: c.correct ? 1 : 0.2, weight: c.kind === 'exercise' ? 0.6 : 0.4, at: c.at, source: 'complexity', independent: c.correct, note: `Complexity ${c.kind} ${c.id}: ${c.correct ? 'correct' : 'incorrect'}` });
  for (const l of inp.labs ?? []) ev.push({ skill: l.skill, value: l.value, weight: l.weight ?? 0.5, at: l.at, source: 'lab', independent: l.value >= 0.9, note: l.note });
  for (const d of inp.diagnostic) ev.push({ skill: d.skill, value: d.correct ? 1 : 0, weight: 0.6, at: d.at, source: 'diagnostic', independent: d.correct, note: `Diagnostic question: ${d.correct ? 'correct' : 'incorrect'}` });
  return ev;
}

// ---------- mastery ----------
export interface SkillStatus {
  skill: Skill; state: MasteryState; confidence: 'none' | 'low' | 'moderate' | 'high';
  weight: number; rate: number | null; evidenceCount: number;
  /** human-readable reasons for the state */ because: string[];
  /** what would move the skill up (or what is blocking Mastered) */ next: string;
}

export function computeSkills(evidence: Evidence[], now: number): SkillStatus[] {
  return SKILLS.map((skill) => {
    const evs = evidence.filter((e) => e.skill === skill);
    const w = (e: Evidence) => e.weight * Math.pow(0.5, Math.max(0, now - e.at) / (T.halfLifeDays * DAY));
    const E = evs.reduce((s, e) => s + w(e), 0);
    const rate = E > 0 ? evs.reduce((s, e) => s + w(e) * e.value, 0) / E : null;
    const nonDiag = evs.filter((e) => e.source !== 'diagnostic');
    const problems = new Set(evs.filter((e) => e.source === 'problem' && e.problemId !== undefined).map((e) => e.problemId));
    const indepHard = new Set(evs.filter((e) => e.source === 'problem' && e.independent && e.value >= 0.85 && e.difficulty !== 'Easy' && e.problemId !== undefined).map((e) => e.problemId)).size;
    const goodReview = evs.some((e) => e.source === 'review' && e.value >= 0.95);

    let state: MasteryState;
    const because: string[] = [];
    if (E < T.minEvidence) state = 'Unknown';
    else if (E < T.fewEvidence) { state = 'Learning'; because.push('Only a little evidence so far, so no stronger claim is made.'); }
    else if (rate! < T.developing) state = 'Learning';
    else if (rate! < T.proficient) state = 'Developing';
    else if (rate! < T.mastered || E < T.masteredEvidence) state = 'Proficient';
    else state = indepHard >= T.masteredIndependentHard && goodReview ? 'Mastered' : 'Proficient';
    // diagnostic answers alone can never certify more than Developing
    if (nonDiag.length === 0 && STATE_ORDER.indexOf(state) > STATE_ORDER.indexOf('Developing')) { state = 'Developing'; because.push('Based on diagnostic questions only; solve problems to show it.'); }
    // Proficient needs at least two distinct problems/reviews, not one lucky result
    if (state === 'Proficient' && new Set(nonDiag.map((e) => `${e.source}:${e.problemId ?? e.note}`)).size < 2) { state = 'Developing'; because.push('Proficient needs at least two separate pieces of evidence.'); }

    const indep = evs.filter((e) => e.source === 'problem' && e.independent && e.problemId !== undefined);
    const others = [...new Set(evs.filter((e) => e.source !== 'problem').map((e) => ({ review: 'reviews', complexity: 'complexity work', diagnostic: 'diagnostic questions', lab: 'lab exercises', problem: '' })[e.source]))];
    if (evs.length) because.unshift(`${evs.length} piece(s) of evidence from ${problems.size} problem(s)${others.length ? ` and ${others.join(', ')}` : ''}; weighted success ${(rate! * 100).toFixed(0)}%.`);
    const recent = [...evs].filter((e) => e.source === 'problem' && e.note).sort((a, b) => b.at - a.at).slice(0, 4);
    if (recent.length) because.push(`Most recent: ${recent.map((e) => e.note).join('; ')}.`);
    if (indep.length) because.push(`${new Set(indep.map((e) => e.problemId)).size} problem(s) solved without hints.`);
    const hinted = evs.filter((e) => e.note.includes('with hints'));
    if (hinted.length) because.push(`${new Set(hinted.map((e) => e.problemId)).size} problem(s) solved with hints (counted at about half credit).`);

    let next = '';
    if (state === 'Unknown') next = 'Solve a problem that uses this skill, or take the diagnostic.';
    else if (state === 'Learning') next = E < T.fewEvidence ? 'Solve one or two more problems on this skill.' : 'Practise easier problems on this skill before moving up; use the Coach.';
    else if (state === 'Developing') next = 'Solve a few more problems without hints to reach Proficient.';
    else if (state === 'Proficient') next = `For Mastered: ${[E < T.masteredEvidence ? 'more evidence' : '', rate! < T.mastered ? `success rate of ${T.mastered * 100}%+` : '', indepHard < T.masteredIndependentHard ? `${T.masteredIndependentHard - indepHard} more independent Medium/Hard solve(s)` : '', !goodReview ? 'a successful spaced review' : ''].filter(Boolean).join(', ') || 'keep it up'}.`;
    else next = 'Keep it fresh with spaced reviews.';
    const confidence: SkillStatus['confidence'] = E < T.minEvidence ? 'none' : E < T.fewEvidence ? 'low' : E < T.masteredEvidence ? 'moderate' : 'high';
    return { skill, state, confidence, weight: Number(E.toFixed(2)), rate: rate === null ? null : Number(rate.toFixed(3)), evidenceCount: evs.length, because, next };
  });
}

// ---------- weakness analyzer ----------
export interface Weakness {
  id: string; kind: 'demonstrated' | 'watch'; skill?: Skill; title: string; evidence: string[]; advice: string;
  action?: { label: string; href: string };
}

export interface AnalysisInput extends EvidenceInput { findings: FindingInfo[]; now: number }

const SKILL_REMEDIATION: Partial<Record<Skill, number[]>> = {
  'binary search boundaries': [704, 35, 74, 153], 'hash-map operations': [217, 242, 1, 49], 'pointer manipulation': [206, 141, 21, 125],
  recursion: [104, 226, 21, 78], 'tree traversal': [104, 226, 102, 98], 'graph traversal': [200, 733, 133, 207], 'dynamic programming': [70, 198, 322, 300],
  'array traversal': [217, 121, 53, 238], 'edge-case reasoning': [217, 121, 242, 20],
};
export function remediationFor(skill: Skill, problems: ProblemInfo[]): ProblemInfo[] {
  const byId = new Map(problems.map((p) => [p.id, p]));
  return (SKILL_REMEDIATION[skill] ?? []).map((id) => byId.get(id)).filter((p): p is ProblemInfo => !!p && p.hasTests && !p.solved);
}
const href = (id: number) => `#/problem/${id}`;

export function analyzeWeaknesses(inp: AnalysisInput): Weakness[] {
  const { now } = inp; const out: Weakness[] = []; const win = T.weaknessWindowDays * DAY;
  const pById = new Map(inp.problems.map((p) => [p.id, p]));
  const recent = (t: number) => now - t <= win;

  // A. skills with several recent failing/hint-reliant outcomes and a low success rate
  const outcomes = problemOutcomes(inp.submissions).filter((o) => recent(o.at));
  const skillNeg = new Map<Skill, { neg: ProblemOutcome[]; all: ProblemOutcome[] }>();
  for (const o of outcomes) {
    const p = pById.get(o.problemId); if (!p || o.outcome === 'insufficient') continue;
    const first = skillsOfProblem(p)[0]; if (!first) continue; // judge by the primary skill only, to avoid double counting
    const e = skillNeg.get(first) ?? skillNeg.set(first, { neg: [], all: [] }).get(first)!;
    e.all.push(o); if (o.outcome === 'failing' || o.outcome === 'solved-with-hints') e.neg.push(o);
  }
  for (const [skill, { neg, all }] of skillNeg) {
    const rate = all.reduce((s, o) => s + o.value, 0) / all.length;
    const title = (o: ProblemOutcome) => pById.get(o.problemId)?.title ?? `#${o.problemId}`;
    if (neg.length >= T.weaknessMinNegatives && rate < T.weaknessMaxRate + 0.2) {
      const rem = remediationFor(skill, inp.problems)[0];
      out.push({ id: `skill:${skill}`, kind: 'demonstrated', skill, title: `Struggling with ${skill}`, evidence: [`${neg.length} of ${all.length} recent problems on this skill were unsolved or needed hints: ${neg.slice(0, 4).map(title).join(', ')}.`, `Average outcome score ${(rate * 100).toFixed(0)}% over the last ${T.weaknessWindowDays} days.`], advice: rem ? `Do an easier problem on this skill first: ${rem.title}.` : 'Review the Coach pattern guide for this skill, then retry one of the problems without hints.', action: rem ? { label: `Open ${rem.title}`, href: href(rem.id) } : undefined });
    } else if (neg.length >= 1 && neg.length < T.weaknessMinNegatives) {
      out.push({ id: `watch:${skill}`, kind: 'watch', skill, title: `Early signs on ${skill}`, evidence: [`${neg.length} recent problem(s) unsolved or solved with hints (${neg.map(title).join(', ')}).`], advice: 'Not enough evidence yet to call this a weakness. Keep practising it.' });
    }
  }

  // B. recurring Detective categories (only 'certain'/'likely' findings; never infrastructure)
  const byCat = new Map<string, FindingInfo[]>();
  for (const f of inp.findings) if (recent(f.at) && f.kind !== 'infrastructure' && f.confidence !== 'possible') (byCat.get(f.category) ?? byCat.set(f.category, []).get(f.category)!).push(f);
  for (const [cat, fs] of byCat) {
    const subs = new Set(fs.map((f) => f.submissionId)), probs = new Set(fs.map((f) => f.problemId));
    const skill = CATEGORY_SKILL[cat];
    const names = [...probs].slice(0, 4).map((id) => pById.get(id)?.title ?? `#${id}`).join(', ');
    const rem = skill ? remediationFor(skill, inp.problems)[0] : undefined;
    if (subs.size >= T.categoryMinSubmissions && probs.size >= T.categoryMinProblems && cat !== 'infrastructure') {
      out.push({ id: `cat:${cat}`, kind: 'demonstrated', skill, title: `Recurring mistake: ${cat}`, evidence: [`The Detective found this in ${subs.size} failed runs across ${probs.size} problems (${names}).`], advice: ADVICE[cat] ?? 'Look at the Detective hints for these runs and compare the pattern.', action: rem ? { label: `Practise with ${rem.title}`, href: href(rem.id) } : cat.includes('complexity') ? { label: 'Open the Complexity Lab', href: '#/complexity' } : undefined });
    } else if (subs.size >= 2) {
      out.push({ id: `watchcat:${cat}`, kind: 'watch', skill, title: `Possible pattern: ${cat}`, evidence: [`Seen in ${subs.size} failed runs on ${probs.size} problem(s): not yet enough to call it recurring.`], advice: 'Keep an eye on it.' });
    }
  }

  // C. hint reliance
  const solved = problemOutcomes(inp.submissions).filter((o) => o.outcome.startsWith('solved'));
  if (solved.length >= 4) {
    const hinted = solved.filter((o) => o.usedHints).length;
    if (hinted / solved.length >= 0.6) out.push({ id: 'hints', kind: 'demonstrated', title: 'Relying on hints', evidence: [`${hinted} of ${solved.length} solved problems used hints or Coach help.`], advice: 'Next time, stay at Coach level 0 for the first 15 minutes and write your own answers to steps 1–6 before asking for help.' });
  }

  // D. forgetting (reviews rated "again")
  const again = inp.reviews.filter((r) => r.rating === 'again' && now - r.at <= 30 * DAY);
  if (again.length >= 3) out.push({ id: 'forgetting', kind: 'demonstrated', title: 'Forgetting solved problems', evidence: [`${again.length} reviews rated "again" in the last 30 days: ${[...new Set(again.map((r) => pById.get(r.problemId)?.title ?? r.problemId))].slice(0, 4).join(', ')}.`], advice: 'Re-derive these solutions in your own words on the Notes tab, and review them more often.', action: { label: 'Open the review queue', href: '#/review' } });
  else if (again.length >= 1) out.push({ id: 'watch:forgetting', kind: 'watch', title: 'A review did not stick', evidence: [`${again.length} review(s) rated "again" recently.`], advice: 'One lapse is normal. The scheduler already brings these back sooner.' });

  // E. complexity analysis
  const cx = inp.complexity.filter((c) => c.kind === 'exercise');
  const firstTry = new Map<string, boolean>(); for (const c of [...cx].sort((a, b) => a.at - b.at)) if (!firstTry.has(c.id)) firstTry.set(c.id, c.correct);
  if (firstTry.size >= 4) {
    const right = [...firstTry.values()].filter(Boolean).length;
    if (right / firstTry.size < 0.5) out.push({ id: 'complexity', kind: 'demonstrated', skill: 'complexity analysis', title: 'Complexity classification', evidence: [`Only ${right} of ${firstTry.size} complexity exercises were right on the first try.`], advice: 'Re-read the Learn tab, then count how often the innermost statement runs for a small n by hand.', action: { label: 'Open the Complexity Lab', href: '#/complexity' } });
  }
  return out.sort((a, b) => Number(b.kind === 'demonstrated') - Number(a.kind === 'demonstrated'));
}

const ADVICE: Record<string, string> = {
  'binary search boundaries': 'Before another binary-search problem, do a pure boundary exercise: write the loop invariant in a comment (“the answer is in [lo, hi]”) and check both updates against it.',
  'loop boundaries': 'For each failing loop, write the first and last index it touches for n = 0, 1, 2 and compare with the first/last index you need.',
  'off-by-one': 'Before running, trace the smallest input by hand and note the first and last iteration.',
  'edge-case reasoning': 'Before coding, list the edge inputs (empty, one element, duplicates, negatives) and walk each through your plan.',
  'hash-map operations': 'Decide the order of lookup and store explicitly: “look up what I need, then record what I have”.',
  recursion: 'State the base case and the “smaller problem” in a comment before writing the recursive call.',
  'pointer manipulation': 'Draw the nodes and arrows before and after each assignment; write assignments in an order that never loses a reference.',
  'complexity analysis': 'Count how many times the innermost statement runs and compare with the constraints before you code.',
  'dynamic programming': 'Write the state, transition and base cases in words first.',
  debugging: 'Use the Visualize tab on the smallest failing input and find the first step where reality differs from your expectation.',
};

// ---------- recommendations ----------
export interface Recommendation { kind: 'diagnostic' | 'review' | 'unfinished' | 'remediation' | 'progress' | 'lab'; title: string; reason: string; evidence: string[]; href: string; problemId?: number }

export const STAGES = [
  { n: 1, name: 'Programming foundations', skills: ['array traversal', 'edge-case reasoning', 'debugging'] as Skill[] },
  { n: 2, name: 'Data structures', skills: ['hash-map operations', 'pointer manipulation', 'tree traversal'] as Skill[] },
  { n: 3, name: 'Algorithmic patterns', skills: ['binary search boundaries', 'recursion', 'graph traversal', 'complexity analysis'] as Skill[] },
  { n: 4, name: 'Advanced problem solving', skills: ['dynamic programming'] as Skill[] },
];
export function currentStage(skills: SkillStatus[]): { n: number; name: string; missing: Skill[] } {
  const at = (s: Skill) => STATE_ORDER.indexOf(skills.find((x) => x.skill === s)!.state);
  for (const st of STAGES) { const missing = st.skills.filter((s) => at(s) < STATE_ORDER.indexOf('Developing')); if (missing.length) return { n: st.n, name: st.name, missing }; }
  return { n: 4, name: STAGES[3]!.name, missing: [] };
}

export interface RecommendInput { problems: ProblemInfo[]; skills: SkillStatus[]; weaknesses: Weakness[]; dueReviewIds: number[]; diagnosticTaken: boolean; hasAnyEvidence: boolean }

const TARGET_DIFF: Record<MasteryState, ('Easy' | 'Medium' | 'Hard')[]> = {
  Unknown: ['Easy'], Learning: ['Easy'], Developing: ['Easy', 'Medium'], Proficient: ['Medium', 'Hard'], Mastered: ['Hard', 'Medium'],
};

/** Ordered recommendations with reasons. The first one is "the" next step. */
export function recommend(inp: RecommendInput): Recommendation[] {
  const out: Recommendation[] = []; const byId = new Map(inp.problems.map((p) => [p.id, p]));
  if (!inp.diagnosticTaken && !inp.hasAnyEvidence) out.push({ kind: 'diagnostic', title: 'Take the diagnostic', reason: 'You have no history yet. A 17-question check tells AlgoVault where to start; it takes about 10 minutes and nothing is graded against you.', evidence: [], href: '#/diagnostic' });
  const due = inp.dueReviewIds.map((id) => byId.get(id)).find((p) => p?.hasTests);
  if (due) out.push({ kind: 'review', title: `Review: ${due.title}`, reason: 'This review is due. Spaced repetition works best when reviews are done on time.', evidence: [`${inp.dueReviewIds.length} review(s) due`], href: `#/problem/${due.id}?mode=review`, problemId: due.id });
  const unfinished = inp.problems.filter((p) => p.status === 'attempted' && p.hasTests).sort((a, b) => (b.lastActivityAt ?? '').localeCompare(a.lastActivityAt ?? ''))[0];
  if (unfinished) out.push({ kind: 'unfinished', title: `Finish: ${unfinished.title}`, reason: 'You started this problem and have not solved it yet.', evidence: [], href: `#/problem/${unfinished.id}`, problemId: unfinished.id });
  for (const w of inp.weaknesses.filter((x) => x.kind === 'demonstrated' && x.action).slice(0, 2)) {
    const m = /#\/problem\/(\d+)/.exec(w.action!.href);
    out.push({ kind: w.action!.href.includes('complexity') ? 'lab' : 'remediation', title: w.action!.label, reason: `${w.title}. ${w.advice}`, evidence: w.evidence, href: w.action!.href, problemId: m ? Number(m[1]) : undefined });
  }
  // progression: focus on the lowest-ranked skill in the current stage that has evidence or is required for it
  const stage = currentStage(inp.skills);
  const focus = stage.missing.map((s) => inp.skills.find((x) => x.skill === s)!).sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state))[0];
  if (focus) {
    const diffs = TARGET_DIFF[focus.state];
    const ranked = inp.problems.filter((p) => p.hasTests && p.status === 'unseen' && skillsOfProblem(p)[0] === focus.skill && diffs.includes(p.difficulty))
      .sort((a, b) => diffs.indexOf(a.difficulty) - diffs.indexOf(b.difficulty));
    const pick = ranked[0] ?? remediationFor(focus.skill, inp.problems)[0];
    if (pick) out.push({ kind: 'progress', title: `${pick.title} (${pick.difficulty})`, reason: `Stage ${stage.n} (${stage.name}): ${focus.skill} is ${focus.state.toLowerCase()}${focus.confidence === 'none' ? ' (no evidence yet)' : ''}, and ${focus.state === 'Unknown' || focus.state === 'Learning' ? 'an easy problem is the right size' : 'this is the next step up'}.`, evidence: [focus.because[0] ?? 'No evidence yet for this skill.'], href: `#/problem/${pick.id}`, problemId: pick.id });
  }
  const seen = new Set<string>(); return out.filter((r) => (seen.has(r.href) ? false : (seen.add(r.href), true)));
}
