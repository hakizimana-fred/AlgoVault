import { describe, expect, it } from 'vitest';
import { analyzeWeaknesses, collectEvidence, computeSkills, currentStage, problemOutcomes, recommend, skillsOfProblem, type AnalysisInput, type FindingInfo, type ProblemInfo, type SubmissionInfo } from '../server/learn/model.ts';

const NOW = Date.UTC(2026, 9, 20); const DAY = 86_400_000;
const mk = (id: number, title: string, difficulty: ProblemInfo['difficulty'], topic: string, patterns: string[] = [], solved = false): ProblemInfo => ({ id, title, difficulty, topic, patterns, solved, hasTests: true, status: solved ? 'solved_independent' : 'unseen', lastActivityAt: null });
const PROBLEMS: ProblemInfo[] = [
  mk(704, 'Binary Search', 'Easy', 'Binary Search', ['binary search']), mk(35, 'Search Insert Position', 'Easy', 'Binary Search', ['binary search']), mk(74, 'Search a 2D Matrix', 'Medium', 'Binary Search', ['binary search']),
  mk(153, 'Find Minimum in Rotated Sorted Array', 'Medium', 'Binary Search', ['binary search']), mk(33, 'Search in Rotated Sorted Array', 'Medium', 'Binary Search', ['binary search']),
  mk(1, 'Two Sum', 'Easy', 'Arrays and Hashing', ['hash map']), mk(217, 'Contains Duplicate', 'Easy', 'Arrays and Hashing', ['hash set']), mk(49, 'Group Anagrams', 'Medium', 'Arrays and Hashing', ['hash map']),
  mk(206, 'Reverse Linked List', 'Easy', 'Linked Lists', ['pointer reversal']), mk(70, 'Climbing Stairs', 'Easy', 'Dynamic Programming', ['1d dp']),
];
let sid = 0;
const sub = (problemId: number, status: string, daysAgo: number, usedHints = false, kind = 'submit', mode = 'practice'): SubmissionInfo => ({ id: ++sid, problemId, kind, mode, status, usedHints, at: NOW - daysAgo * DAY });
const base = (over: Partial<AnalysisInput> = {}): AnalysisInput => ({ problems: PROBLEMS, submissions: [], reviews: [], complexity: [], diagnostic: [], findings: [], now: NOW, ...over });
const skills = (inp: AnalysisInput) => computeSkills(collectEvidence(inp), NOW);
const get = (inp: AnalysisInput, s: string) => skills(inp).find((x) => x.skill === s)!;

describe('mapping', () => {
  it('maps problems to skills by topic and pattern', () => {
    expect(skillsOfProblem(PROBLEMS[0]!)).toContain('binary search boundaries');
    expect(skillsOfProblem(PROBLEMS[5]!)).toEqual(expect.arrayContaining(['array traversal', 'hash-map operations']));
  });
});

describe('problem outcomes', () => {
  it('one failed submit is insufficient evidence; compile and infrastructure errors never count as failures', () => {
    expect(problemOutcomes([sub(1, 'WRONG_ANSWER', 1)])[0]!.outcome).toBe('insufficient');
    expect(problemOutcomes([sub(1, 'COMPILE_ERROR', 3), sub(1, 'COMPILE_ERROR', 2), sub(1, 'INTERNAL_ERROR', 2), sub(1, 'ACCEPTED', 1)])[0]!.outcome).toBe('solved-independent');
  });
  it('distinguishes independent, after-failures, hints and failing', () => {
    const o = (s: SubmissionInfo[]) => problemOutcomes(s)[0]!;
    expect(o([sub(1, 'ACCEPTED', 1)]).value).toBe(1);
    expect(o([sub(1, 'WRONG_ANSWER', 2), sub(1, 'ACCEPTED', 1)]).outcome).toBe('solved-after-failures');
    expect(o([sub(1, 'ACCEPTED', 1, true)]).outcome).toBe('solved-with-hints');
    expect(o([sub(1, 'WRONG_ANSWER', 3), sub(1, 'TIME_LIMIT_EXCEEDED', 2)]).outcome).toBe('failing');
  });
  it('runs and review-mode submits are ignored', () => { expect(problemOutcomes([sub(1, 'ACCEPTED', 1, false, 'run'), sub(1, 'ACCEPTED', 1, false, 'submit', 'review')])).toEqual([]); });
});

describe('mastery states', () => {
  it('no evidence: Unknown with confidence none', () => { const s = get(base(), 'recursion'); expect(s.state).toBe('Unknown'); expect(s.confidence).toBe('none'); });
  it('a single solved easy problem is only Learning (not enough evidence)', () => {
    const s = get(base({ submissions: [sub(704, 'ACCEPTED', 1)] }), 'binary search boundaries');
    expect(s.state).toBe('Learning'); expect(s.because.join(' ')).toContain('little evidence');
  });
  it('solving several problems independently reaches Proficient but not Mastered without hard solves and a review', () => {
    const s = get(base({ submissions: [704, 35, 74, 153, 33].map((id) => sub(id, 'ACCEPTED', 2)).concat([sub(704, 'ACCEPTED', 3)]) }), 'binary search boundaries');
    expect(['Proficient', 'Mastered']).toContain(s.state);
    const m = get(base({ submissions: [704, 35, 74, 153, 33].map((id) => sub(id, 'ACCEPTED', 2)), reviews: [{ problemId: 74, rating: 'good', at: NOW - DAY, intervalDays: 3 }, { problemId: 704, rating: 'easy', at: NOW - DAY, intervalDays: 3 }] }), 'binary search boundaries');
    expect(m.state).toBe('Mastered');
    const noReview = get(base({ submissions: [704, 35, 74, 153, 33].map((id) => sub(id, 'ACCEPTED', 2)) }), 'binary search boundaries');
    expect(noReview.state).toBe('Proficient'); expect(noReview.next).toContain('spaced review');
  });
  it('mastery is never granted for easy problems only', () => {
    const s = get(base({ submissions: [704, 35, 1, 217, 206, 70].map((id) => sub(id, 'ACCEPTED', 2)), reviews: [{ problemId: 704, rating: 'easy', at: NOW - DAY, intervalDays: 3 }] }), 'binary search boundaries');
    expect(s.state).not.toBe('Mastered');
  });
  it('hints reduce credit', () => {
    const indep = get(base({ submissions: [704, 35, 74].map((id) => sub(id, 'ACCEPTED', 2)) }), 'binary search boundaries');
    const hinted = get(base({ submissions: [704, 35, 74].map((id) => sub(id, 'ACCEPTED', 2, true)) }), 'binary search boundaries');
    expect(hinted.rate!).toBeLessThan(indep.rate!); expect(hinted.state).not.toBe('Mastered');
  });
  it('diagnostic answers alone cannot certify more than Developing', () => {
    const s = get(base({ diagnostic: Array.from({ length: 6 }, () => ({ skill: 'recursion' as const, correct: true, at: NOW, stage: 3 })) }), 'recursion');
    expect(s.state).toBe('Developing'); expect(s.because.join(' ')).toContain('diagnostic');
  });
  it('old evidence fades', () => {
    const fresh = get(base({ submissions: [sub(704, 'ACCEPTED', 1), sub(35, 'ACCEPTED', 1)] }), 'binary search boundaries');
    const old = get(base({ submissions: [sub(704, 'ACCEPTED', 400), sub(35, 'ACCEPTED', 400)] }), 'binary search boundaries');
    expect(old.weight).toBeLessThan(fresh.weight / 10);
  });
  it('stage follows the skills', () => {
    expect(currentStage(skills(base())).n).toBe(1);
  });
});

const fnd = (submissionId: number, problemId: number, category: string, over: Partial<FindingInfo> = {}): FindingInfo => ({ submissionId, problemId, category, kind: 'static', confidence: 'likely', rule: 'x', at: NOW - DAY, ...over });

describe('weakness analyzer', () => {
  it('finds nothing when the learner has not attempted anything (absence is not weakness)', () => { expect(analyzeWeaknesses(base())).toEqual([]); });
  it('one failing problem is only a watch item', () => {
    const w = analyzeWeaknesses(base({ submissions: [sub(704, 'WRONG_ANSWER', 3), sub(704, 'WRONG_ANSWER', 2)] }));
    expect(w.map((x) => x.kind)).toEqual(['watch']); expect(w[0]!.advice).toContain('Not enough evidence');
  });
  it('three failing problems on one skill is a demonstrated weakness, with evidence and a targeted action', () => {
    const subs = [74, 153, 33].flatMap((id) => [sub(id, 'WRONG_ANSWER', 5), sub(id, 'TIME_LIMIT_EXCEEDED', 4)]);
    const w = analyzeWeaknesses(base({ submissions: subs }));
    const d = w.find((x) => x.kind === 'demonstrated' && x.skill === 'binary search boundaries')!;
    expect(d.evidence[0]).toContain('3 of 3'); expect(d.action!.href).toBe('#/problem/704');
  });
  it('failures outside the recent window do not count', () => {
    const subs = [74, 153, 33].flatMap((id) => [sub(id, 'WRONG_ANSWER', 200), sub(id, 'WRONG_ANSWER', 199)]);
    expect(analyzeWeaknesses(base({ submissions: subs }))).toEqual([]);
  });
  it('recurring Detective categories need several runs across several problems; "possible" findings and infrastructure are ignored', () => {
    const fs = [fnd(1, 704, 'binary search boundaries'), fnd(2, 704, 'binary search boundaries'), fnd(3, 35, 'binary search boundaries')];
    const w = analyzeWeaknesses(base({ findings: fs }));
    expect(w.find((x) => x.id === 'cat:binary search boundaries')!.advice).toContain('loop invariant');
    expect(analyzeWeaknesses(base({ findings: fs.map((f) => ({ ...f, confidence: 'possible' })) }))).toEqual([]);
    expect(analyzeWeaknesses(base({ findings: fs.map((f) => ({ ...f, kind: 'infrastructure', category: 'infrastructure' })) }))).toEqual([]);
    expect(analyzeWeaknesses(base({ findings: [fnd(1, 704, 'recursion'), fnd(2, 704, 'recursion'), fnd(3, 704, 'recursion')] })).some((x) => x.kind === 'demonstrated')).toBe(false); // one problem only
  });
  it('flags hint reliance only with enough solved problems', () => {
    const three = [1, 217, 206].map((id) => sub(id, 'ACCEPTED', 2, true));
    expect(analyzeWeaknesses(base({ submissions: three })).some((w) => w.id === 'hints')).toBe(false);
    const four = [1, 217, 206, 70].map((id) => sub(id, 'ACCEPTED', 2, true));
    expect(analyzeWeaknesses(base({ submissions: four })).some((w) => w.id === 'hints')).toBe(true);
  });
  it('complexity weakness needs several exercises', () => {
    const wrong = (id: string) => ({ kind: 'exercise' as const, id, correct: false, at: NOW - DAY });
    expect(analyzeWeaknesses(base({ complexity: [wrong('a'), wrong('b')] })).some((w) => w.id === 'complexity')).toBe(false);
    expect(analyzeWeaknesses(base({ complexity: ['a', 'b', 'c', 'd'].map(wrong) })).some((w) => w.id === 'complexity')).toBe(true);
  });
});

describe('recommendations', () => {
  const rec = (inp: AnalysisInput, extra: Partial<Parameters<typeof recommend>[0]> = {}) => recommend({ problems: inp.problems, skills: skills(inp), weaknesses: analyzeWeaknesses(inp), dueReviewIds: [], diagnosticTaken: false, hasAnyEvidence: collectEvidence(inp).length > 0, ...extra });
  it('a brand-new learner is sent to the diagnostic first, with a reason', () => { const r = rec(base()); expect(r[0]!.kind).toBe('diagnostic'); expect(r[0]!.reason.length).toBeGreaterThan(20); });
  it('after the diagnostic, an Easy problem for the current stage is suggested', () => {
    const r = rec(base(), { diagnosticTaken: true }); expect(r[0]!.kind).toBe('progress'); expect(r[0]!.reason).toContain('Stage 1');
  });
  it('due reviews come before everything else', () => { const r = rec(base({ submissions: [sub(1, 'ACCEPTED', 2)] }), { dueReviewIds: [1] }); expect(r[0]!.kind).toBe('review'); expect(r[0]!.href).toContain('mode=review'); });
  it('repeated binary-search failures lead to the easy boundary problem before harder ones', () => {
    const subs = [74, 153, 33].flatMap((id) => [sub(id, 'WRONG_ANSWER', 5), sub(id, 'WRONG_ANSWER', 4)]);
    const inp = base({ submissions: subs, findings: [fnd(1, 74, 'binary search boundaries'), fnd(2, 153, 'binary search boundaries'), fnd(3, 33, 'binary search boundaries')] });
    const r = rec(inp, { diagnosticTaken: true }).filter((x) => x.kind === 'remediation');
    expect(r[0]!.href).toBe('#/problem/704'); expect(r[0]!.reason).toContain('binary search boundaries'); expect(r[0]!.evidence.length).toBeGreaterThan(0);
  });
  it('every recommendation has a reason', () => { for (const r of rec(base({ submissions: [sub(704, 'ACCEPTED', 1)] }), { diagnosticTaken: true })) expect(r.reason.length).toBeGreaterThan(10); });
});
