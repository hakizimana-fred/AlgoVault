import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exportAll } from '../server/core/backup.ts';
import { TRIALS } from '../server/learn/trials.ts';
import { buildSuite, clampParams, runChallenge, templateById, TEMPLATES } from '../server/learn/challenges.ts';
import { startTestServer } from './helpers.ts';

const NAIVE: Record<string, string> = {
  pairs: 'function findPair(nums: number[], target: number): number[] { for (let i = 0; i < nums.length; i++) for (let j = i + 1; j < nums.length; j++) if (nums[i] + nums[j] === target) return [i, j]; return []; }',
  stretches: 'function maxSubarray(nums: number[]): number { let best = -Infinity; for (let i = 0; i < nums.length; i++) { let s = 0; for (let j = i; j < nums.length; j++) { s += nums[j]; if (s > best) best = s; } } return best; }',
  ranges: 'function rangeSums(nums: number[], queries: number[][]): number[] { return queries.map(([l, r]) => { let s = 0; for (let i = l; i <= r; i++) s += nums[i]; return s; }); }',
  ways: 'function countWays(n: number): number { return n < 0 ? 0 : n === 0 ? 1 : countWays(n - 1) + countWays(n - 2) + countWays(n - 3); }',
  brackets: "function isBalanced(s: string): boolean { let prev = ''; while (prev !== s) { prev = s; s = s.replace('()', '').replace('[]', '').replace('{}', ''); } return s.length === 0; }",
  boundaries: 'function lowerBound(nums: number[], target: number): number { for (let i = 0; i < nums.length; i++) if (nums[i] >= target) return i; return nums.length; }',
};

describe('trial definitions are truthful', () => {
  for (const d of TRIALS) {
    it(`${d.id}: both references pass at the trial’s own sizes; the naive approach behaves as the constraints text claims`, async () => {
      const main = templateById(d.main.template), vari = templateById(d.variation.template);
      const mp = clampParams(d.main.params), vp = clampParams(d.variation.params);
      const msuite = buildSuite(main, 1, mp), vsuite = buildSuite(vari, 1, vp);
      expect((await runChallenge(main, msuite, main.ref, 'typescript')).status).toBe('ACCEPTED');
      expect((await runChallenge(vari, vsuite, vari.ref, 'typescript')).status).toBe('ACCEPTED');
      expect(msuite.tests.length).toBeGreaterThan(8);
      const naive = await runChallenge(main, msuite, NAIVE[d.id]!, 'typescript');
      if (d.feasible.maxClass === 'O(n)') expect(naive.status, 'a linear scan must be acceptable when the trial says O(n) is feasible').toBe('ACCEPTED');
      else { expect(naive.status, `${d.id}: the slow approach must not pass`).not.toBe('ACCEPTED'); expect(naive.results.some((r) => r.name?.startsWith('stress') && r.status === 'timeout'), 'it should fail by TIMEOUT on the large input (not by being wrong)').toBe(true); }
      // everything except the large case is solved correctly by the naive code, so only speed separates them
      expect(naive.results.filter((r) => !r.name?.startsWith('stress')).every((r) => r.status === 'passed')).toBe(true);
    }, 120_000);
  }
  it('every trial refers to real templates and has a complete set of ideas and complexity expectations', () => {
    for (const d of TRIALS) { expect(() => templateById(d.main.template)).not.toThrow(); expect(() => templateById(d.variation.template)).not.toThrow(); expect(d.ideas.filter((i) => i.required).length).toBeGreaterThanOrEqual(2); expect(d.time.optimal.length).toBeGreaterThan(0); expect(d.techniques.length).toBeGreaterThan(0); expect(d.main.template).not.toBe(d.variation.template); }
    expect(new Set(TRIALS.map((d) => d.id)).size).toBe(TRIALS.length); expect(TEMPLATES.length).toBeGreaterThanOrEqual(16);
  });
});

describe('Wizard Trial flow', () => {
  let t: Awaited<ReturnType<typeof startTestServer>>;
  beforeAll(async () => { t = await startTestServer(); }); afterAll(async () => { await t.stop(); });
  const answer = (id: number, b: Record<string, unknown>) => t.api('POST', `/api/trials/${id}/answer`, b);
  const defOf = (signature: string) => { const fn = /function (\w+)/.exec(signature)![1]!; return { tpl: TEMPLATES.find((x) => x.fn === fn)!, def: TRIALS.find((d) => templateById(d.main.template).fn === fn || templateById(d.variation.template).fn === fn)! }; };
  let id = 0;

  it('starts with an unlabelled problem and reveals nothing about the topic, the technique or the answer', async () => {
    const v = (await t.api('POST', '/api/trials', {})).json; id = v.id;
    expect(v.stage).toBe('understand'); expect(v.title).toBeNull(); expect(v.feedback).toBeNull(); expect(v.variation).toBeNull();
    expect(JSON.stringify(v)).not.toMatch(/"ref"|techniques|primary|hint/i);
    expect(v.constraintsText).toContain('2 seconds');
    expect((await t.api('POST', '/api/trials', {})).json.id).toBe(id); // only one trial at a time
  });
  it('enforces the order of the steps, minimum effort, and locks earlier answers', async () => {
    expect((await answer(id, { stage: 'approach', text: 'x'.repeat(50) })).status).toBe(409);
    expect((await answer(id, { stage: 'understand', text: 'too short' })).status).toBe(400);
    const ok = await answer(id, { stage: 'understand', text: 'I receive a list of numbers and a target and must return something about pairs.' }); expect(ok.json.stage).toBe('constraints');
    expect((await answer(id, { stage: 'understand', text: 'I want to change my earlier answer now please.' })).status).toBe(409);
    expect((await answer(id, { stage: 'constraints', choice: 'O(banana)', text: 'because of the size of the input' })).status).toBe(400);
    expect((await t.api('PUT', `/api/trials/${id}/code`, { code: 'x' })).status).toBe(409); // not implementing yet
    expect((await t.api('POST', `/api/trials/${id}/run`, { code: 'x' })).status).toBe(409);
  });
  it('a full trial with correct work yields per-dimension feedback and no overall score', async () => {
    let v = (await t.api('GET', `/api/trials/${id}`)).json; const { def } = defOf(v.signature);
    v = (await answer(id, { stage: 'constraints', choice: def.feasible.maxClass, text: 'The largest input is big, so a quadratic or exponential approach is too slow.' })).json; expect(v.stage).toBe('approach');
    const tech: Record<string, string> = { pairs: 'a hash map of seen values', boundaries: 'binary search on the sorted data', ways: 'dynamic programming with a table', stretches: 'dynamic programming keeping the best sum ending here', brackets: 'a stack of open brackets', ranges: 'prefix sums' };
    v = (await answer(id, { stage: 'approach', text: `I would use ${tech[def.id]} because the largest input is too big for checking everything.` })).json; expect(v.stage).toBe('implement');
    const main = templateById(def.main.template);
    expect((await answer(id, { stage: 'implement', action: 'finish' })).status).toBe(409); // must run at least once
    const run = (await t.api('POST', `/api/trials/${id}/run`, { code: main.ref, language: 'typescript' })).json;
    expect(run.result.status).toBe('ACCEPTED'); expect(run).not.toHaveProperty('findings'); // no Detective during the trial
    v = (await answer(id, { stage: 'implement', action: 'finish' })).json; expect(v.stage).toBe('complexity');
    v = (await answer(id, { stage: 'complexity', time: `O(${def.time.optimal[0] === 'logn' ? 'log n' : def.time.optimal[0] === 'n+q' ? 'n + q' : def.time.optimal[0]})`, space: `O(${def.space.optimal[0]})` })).json; expect(v.stage).toBe('justify');
    v = (await answer(id, { stage: 'justify', text: def.ideas.map((i) => i.any[0]).join(' ') + ' because that is what makes the solution correct, and it keeps an eye on every important edge case like an empty input.' })).json; expect(v.stage).toBe('variation');
    expect(v.variation.twist.length).toBeGreaterThan(10); expect(v.title).toBeNull();
    const vt = templateById(def.variation.template);
    expect((await answer(id, { stage: 'variation', action: 'finish', adapt: 'I changed the answer to count instead of return one.' })).status).toBe(409); // must run
    await t.api('POST', `/api/trials/${id}/run`, { code: vt.ref, language: 'typescript' });
    v = (await answer(id, { stage: 'variation', action: 'finish', adapt: 'I changed the answer to count instead of return one.' })).json;
    expect(v.stage).toBe('done'); expect(v.title).toBe(def.title);
    const fb = v.feedback; expect(fb.dimensions.map((d: any) => d.id)).toEqual(['correctness', 'reasoning', 'efficiency', 'edges', 'complexity', 'explanation', 'transfer']);
    expect(JSON.stringify(fb)).not.toMatch(/"(score|total score|overall)"/i);
    expect(fb.dimensions.every((d: any) => ['strong', 'partial', 'weak', 'not shown'].includes(d.status))).toBe(true);
    const by = Object.fromEntries(fb.dimensions.map((d: any) => [d.id, d.status]));
    expect(by.correctness).toBe('strong'); expect(by.transfer).toBe('strong'); expect(by.edges).toBe('strong'); expect(by.complexity).toBe('strong'); expect(by.reasoning).toBe('strong'); expect(by.efficiency).toBe('strong');
    expect(fb.reveal.mainReference).toContain('function'); expect(fb.note).toContain('not added up');
  }, 120_000);
  it('a weak attempt shows weakness where it is, not everywhere (dimensions stay separate)', async () => {
    const v = (await t.api('POST', '/api/trials', {})).json; const wid = v.id; expect(wid).not.toBe(id);
    const { def } = defOf(v.signature); const main = templateById(def.main.template);
    await answer(wid, { stage: 'understand', text: 'Something about numbers and returning an answer for them.' });
    await answer(wid, { stage: 'constraints', choice: 'O(n!)', text: 'I think it needs to be really thorough here.' });
    await answer(wid, { stage: 'approach', text: 'I will just try things until it works, with a loop or two probably.' });
    await t.api('POST', `/api/trials/${wid}/run`, { code: main.starter, language: 'typescript' });
    await answer(wid, { stage: 'implement', action: 'finish' });
    await answer(wid, { stage: 'complexity', time: 'fast', space: 'small' });
    await answer(wid, { stage: 'justify', text: 'It works because I wrote it and it seemed fine to me when I looked at it.' });
    const vt = templateById(def.variation.template);
    await t.api('POST', `/api/trials/${wid}/run`, { code: vt.ref, language: 'typescript' }); // but the variation is solved
    const fb = (await answer(wid, { stage: 'variation', action: 'finish', adapt: 'I did the same thing as before but different.' })).json.feedback;
    const by = Object.fromEntries(fb.dimensions.map((d: any) => [d.id, d.status]));
    expect(by.correctness).toBe('weak'); expect(by.complexity).toBe('weak'); expect(by.reasoning).toBe('weak'); expect(by.explanation).toBe('weak');
    expect(by.transfer).toBe('strong'); // reported independently of the weak dimensions
    expect(['not shown', 'weak']).toContain(by.efficiency);
    expect(fb.detail.mainFindings.length).toBeGreaterThan(0); // post-trial the Detective explains what went wrong
  }, 120_000);
  it('abandoning ends a trial without feedback; history shows dimensions only for finished trials; titles stay hidden for unfinished ones', async () => {
    const v = (await t.api('POST', '/api/trials', {})).json; await t.api('POST', `/api/trials/${v.id}/abandon`, {});
    expect((await t.api('POST', `/api/trials/${v.id}/abandon`, {})).status).toBe(409);
    const list = (await t.api('GET', '/api/trials')).json; expect(list).toHaveLength(3);
    expect(list.find((x: any) => x.id === v.id)).toMatchObject({ stage: 'abandoned', title: null, dimensions: null });
    expect(list.find((x: any) => x.id === id).dimensions).toHaveLength(7);
    expect(new Set(list.map((x: any) => x.title).filter(Boolean)).size).toBe(2); // the trials rotate: different problems each time
  }, 60_000);
  it('trials feed the learner model and are exported', async () => {
    const s = (await t.api('GET', '/api/learning')).json; expect(JSON.stringify(s.skills)).toContain('lab exercises');
    expect(exportAll(t.db).tables.trials!.length).toBe(3);
  });
});
