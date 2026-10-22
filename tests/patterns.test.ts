import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ITEMS, PATTERNS, PATTERN_IDS, detectPatterns, gradePatterns, guidedOptions } from '../shared/patterns.ts';
import { pickNext, patternStats, recommendedMode, type Attempt } from '../server/learn/patterns.ts';
import { startTestServer } from './helpers.ts';

describe('content integrity', () => {
  it('ids unique; every referenced pattern exists; every pattern is the primary of at least one item', () => {
    expect(new Set(ITEMS.map((i) => i.id)).size).toBe(ITEMS.length);
    expect(new Set(PATTERN_IDS).size).toBe(PATTERN_IDS.length);
    for (const i of ITEMS) { expect(PATTERN_IDS).toContain(i.primary); i.also.forEach((a) => expect(PATTERN_IDS).toContain(a)); expect(i.also).not.toContain(i.primary); expect(i.signals.length).toBeGreaterThan(0); expect(i.why.length).toBeGreaterThan(40); }
    for (const p of PATTERNS) expect(ITEMS.some((i) => i.primary === p.id), `no item for ${p.id}`).toBe(true);
    expect(ITEMS.length).toBeGreaterThanOrEqual(24);
  });
  it('titles do not give the pattern away in blind mode, and statements do not name their own technique', () => {
    for (const i of ITEMS) { const t = i.statement.toLowerCase(); for (const bad of ['hash map', 'two pointers', 'sliding window', 'binary search', 'dynamic programming', 'backtracking', 'union-find', 'trie', 'topological', 'greedy', 'prefix sum', 'xor', 'heap', 'bfs', 'dfs']) expect(new RegExp(`\\b${bad}\\b`).test(t), `${i.id} mentions ${bad}`).toBe(false); }
  });
  it('comparisons are well formed', () => { for (const i of ITEMS) for (const c of i.compare ?? []) { expect(c.time && c.space && c.tradeoff).toBeTruthy(); } expect(ITEMS.filter((i) => i.compare).length).toBeGreaterThanOrEqual(5); });
  it('guided options always contain the answer, have five distinct choices, and vary the answer position', () => {
    const pos = new Set<number>();
    for (const i of ITEMS) { const o = guidedOptions(i); expect(o).toContain(i.primary); expect(new Set(o).size).toBe(o.length); expect(o.length).toBe(5); pos.add(o.indexOf(i.primary)); }
    expect(pos.size).toBeGreaterThan(2);
  });
});

describe('grading', () => {
  const item = ITEMS.find((i) => i.id === 'sorted-pair')!;
  it('primary, alternative, wrong, and guessing-everything', () => {
    expect(gradePatterns(item, ['two-pointers']).correct).toBe(true);
    const alt = gradePatterns(item, ['binary-search']); expect(alt.correct).toBe(true); expect(alt.viaAlternative).toBe(true);
    expect(gradePatterns(item, ['hashing']).correct).toBe(false);
    expect(gradePatterns(item, ['hashing', 'heap', 'stack', 'two-pointers']).correct).toBe(false);
    expect(gradePatterns(item, []).correct).toBe(false);
  });
  it('free-text detection finds synonyms, ignores substrings of other words', () => {
    expect(detectPatterns('I would use a hash map to remember values')).toEqual(['hashing']);
    expect(detectPatterns('Two pointers, one at each end')).toContain('two-pointers');
    expect(detectPatterns('sliding window with a frequency map')).toEqual(expect.arrayContaining(['sliding-window', 'hashing']));
    expect(detectPatterns('Kahn’s algorithm / topological ordering')).toContain('topological-sort');
    expect(detectPatterns('I would sort it and be careful')).toEqual([]);
    expect(detectPatterns('a bitter setting')).toEqual([]); // "bit" and "set" inside other words
  });
});

const A = (itemId: string, mode: Attempt['mode'], correct: boolean, at = 1, chosen: string[] = []): Attempt => ({ itemId, mode, correct, at, chosen });
describe('selection and stats', () => {
  it('serves unseen items first, favouring weak patterns, then retries misses', () => {
    const first = pickNext([], 'guided'); expect(first.reason).toContain('New problem');
    const wrongHash = ITEMS.filter((i) => i.primary === 'dynamic-programming').slice(0, 1).flatMap((i) => [A(i.id, 'guided', false, 1), A(i.id, 'guided', false, 2)]);
    const next = pickNext(wrongHash, 'guided'); expect(next.item.primary).toBe('dynamic-programming'); expect(next.item.id).not.toBe(wrongHash[0]!.itemId); expect(next.reason).toContain('missing');
    const all = ITEMS.map((i, k) => A(i.id, 'guided', i.id !== 'brackets', k + 1));
    expect(pickNext(all, 'guided').item.id).toBe('brackets');
    expect(pickNext(all, 'blind').reason).toMatch(/new problem/i); // seen in guided mode does not count for blind
  });
  it('recommends removing scaffolding only after solid results', () => {
    expect(recommendedMode([]).mode).toBe('guided');
    const g = Array.from({ length: 6 }, (_, k) => A(ITEMS[k]!.id, 'guided', true));
    expect(recommendedMode(g).mode).toBe('open');
    const o = Array.from({ length: 6 }, (_, k) => A(ITEMS[k]!.id, 'open', true));
    expect(recommendedMode([...g, ...o]).mode).toBe('blind');
    expect(recommendedMode([...g.slice(0, 5).map((a) => ({ ...a, correct: false }))]).mode).toBe('guided');
  });
  it('stats show a pattern as meaningful only with at least 3 attempts, and report repeated confusions', () => {
    const sw = ITEMS.filter((i) => i.primary === 'sliding-window')[0]!, dp = ITEMS.filter((i) => i.primary === 'dynamic-programming');
    const att = [A(sw.id, 'open', false, 1, ['two-pointers']), A(sw.id, 'open', false, 2, ['two-pointers']), A(dp[0]!.id, 'open', true), A(dp[1]!.id, 'open', true), A(dp[2]!.id, 'open', false, 3, ['greedy'])];
    const s = patternStats(att);
    expect(s.perPattern.find((p) => p.pattern === 'sliding-window')!.enough).toBe(false);
    expect(s.perPattern.find((p) => p.pattern === 'dynamic-programming')).toMatchObject({ attempts: 3, correct: 2, enough: true });
    expect(s.confusions).toEqual([{ chose: 'two-pointers', instead: 'sliding-window', count: 2 }]);
  });
});

describe('API', () => {
  let t: Awaited<ReturnType<typeof startTestServer>>;
  beforeAll(async () => { t = await startTestServer(); }); afterAll(async () => { await t.stop(); });
  it('never leaks answers before the learner answers; blind mode hides title and options', async () => {
    const g = (await t.api('GET', '/api/patterns/next?mode=guided')).json; expect(JSON.stringify(g)).not.toMatch(/primary|why|signals/); expect(g.options).toHaveLength(5); expect(g.title).toBeTruthy();
    const b = (await t.api('GET', '/api/patterns/next?mode=blind')).json; expect(b.title).toBeNull(); expect(b.options).toBeNull(); expect(b.clues).toEqual([]);
    const o = (await t.api('GET', '/api/patterns/next?mode=open')).json; expect(o.options).toHaveLength(PATTERNS.length); expect(o.clues).toEqual([]);
  });
  it('requires the thinking steps before grading, then reveals the explanation', async () => {
    const g = (await t.api('GET', '/api/patterns/next?mode=guided')).json;
    const item = ITEMS.find((i) => i.id === g.id)!;
    expect((await t.api('POST', `/api/patterns/${g.id}/answer`, { mode: 'guided', chosen: [item.primary], straightforward: '', reasoning: 'because reasons here' })).status).toBe(400);
    expect((await t.api('POST', `/api/patterns/${g.id}/answer`, { mode: 'guided', chosen: ['trie', 'heap'].filter((x) => !g.options.includes(x))[0] ?? 'not-a-pattern', straightforward: 'check all pairs, quadratic', reasoning: 'because reasons here' })).status).toBe(400);
    const r = await t.api('POST', `/api/patterns/${g.id}/answer`, { mode: 'guided', chosen: [item.primary], straightforward: 'The simple way is brute force over everything.', reasoning: 'The signals in the statement point to it.' });
    expect(r.status).toBe(200); expect(r.json.grade.correct).toBe(true); expect(r.json.reveal.why.length).toBeGreaterThan(20);
  });
  it('blind answers are keyword-graded and can be self-graded; stats and export include them', async () => {
    const r = await t.api('POST', '/api/patterns/pair-target/answer', { mode: 'blind', text: 'Use a dictionary of seen numbers', straightforward: 'Try all pairs which is n squared work.', reasoning: 'A lookup replaces the inner search loop.' });
    expect(r.json.detected).toEqual(['hashing']); expect(r.json.grade.correct).toBe(true);
    const w = await t.api('POST', '/api/patterns/pair-target/answer', { mode: 'blind', text: 'make it faster somehow', straightforward: 'Try all pairs which is n squared work.', reasoning: 'I just think it is faster.' });
    expect(w.json.grade.correct).toBe(false);
    expect((await t.api('POST', `/api/patterns/attempts/${w.json.attemptId}/self-grade`, {})).status).toBe(200);
    expect((await t.api('GET', '/api/patterns/meta')).json.stats.total).toBeGreaterThanOrEqual(3);
  });
});
