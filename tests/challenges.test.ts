import { describe, expect, it } from 'vitest';
import { DEFAULT_PARAMS, DISTRIBUTIONS, TEMPLATES, buildSuite, clampParams, pickMutant, refFn, rng, runChallenge, specOf, templateById, type ChallengeParams } from '../server/learn/challenges.ts';
import { applyMutation, mutationCandidates, orderCandidates, parses } from '../server/learn/mutate.ts';
import { diagnose } from '../server/learn/detective.ts';

const randomParams = (seed: number): ChallengeParams => { const r = rng(seed); return clampParams({ size: 1 + Math.floor(r() * 40), range: 1 + Math.floor(r() * 100), distribution: DISTRIBUTIONS[Math.floor(r() * 5)], edgeCases: r() < 0.7, stress: false }); };

describe('parameters', () => {
  it('clamps hostile input to safe ranges and falls back to defaults', () => {
    expect(clampParams({ size: 1e9, range: -5, distribution: 'bogus' as never })).toMatchObject({ size: 500, range: 1, distribution: 'random' });
    expect(clampParams({ size: 'x' as never })).toMatchObject({ size: DEFAULT_PARAMS.size });
    expect(clampParams({})).toEqual(DEFAULT_PARAMS); expect(clampParams({ stressSize: 1e12 }).stressSize).toBe(1_000_000);
  });
});

describe('suites are deterministic and follow each template’s constraints', () => {
  it('same seed -> same suite; different seed -> different suite', () => {
    for (const t of TEMPLATES) {
      const a = buildSuite(t, 5, DEFAULT_PARAMS), b = buildSuite(t, 5, DEFAULT_PARAMS), c = buildSuite(t, 6, DEFAULT_PARAMS);
      expect(JSON.stringify(a.tests)).toBe(JSON.stringify(b.tests));
      expect(JSON.stringify(a.tests.map((x) => x.input))).not.toBe(JSON.stringify(c.tests.map((x) => x.input)));
      expect(a.tests.length).toBeGreaterThanOrEqual(7);
    }
  });
  it('over many seeds and parameter combinations: reference output equals the stored expected value, inputs satisfy the stated preconditions', () => {
    for (const t of TEMPLATES) for (let seed = 1; seed <= 25; seed++) {
      const p = randomParams(seed * 31 + t.id.length); const suite = buildSuite(t, seed, p); const f = refFn(t);
      for (const test of suite.tests) {
        const input = test.input as unknown[]; const out = f(...JSON.parse(JSON.stringify(input)));
        expect(out).toEqual(test.expected);
        if (t.validate) expect(t.validate(input, out), `${t.id} seed ${seed} ${test.name}`).toBe(true);
        const sorted = (a: unknown) => (a as number[]).every((x, i, arr) => i === 0 || arr[i - 1]! <= x);
        if (t.id === 'lower-bound') expect(sorted(input[0])).toBe(true);
        if (t.id === 'merge-sorted') { expect(sorted(input[0])).toBe(true); expect(sorted(input[1])).toBe(true); }
        if (t.id === 'find-pair') { const [nums, target] = input as [number[], number]; expect(nums.length).toBeGreaterThanOrEqual(2); expect(nums.some((x, i) => nums.some((y, j) => i !== j && x + y === target))).toBe(true); }
        if (t.id === 'max-subarray') expect((input[0] as number[]).length).toBeGreaterThan(0);
        if (t.id === 'range-sums') { const [nums, qs] = input as [number[], number[][]]; for (const [l, r] of qs) { expect(l).toBeGreaterThanOrEqual(0); expect(l).toBeLessThanOrEqual(r!); expect(r!).toBeLessThan(nums.length); } }
        if (t.id === 'balanced-brackets') expect(/^[()[\]{}]*$/.test(input[0] as string)).toBe(true);
        if (t.id === 'count-ways') expect(input[0] as number).toBeLessThanOrEqual(35);
        if (t.id === 'count-occurrences') expect(sorted(input[0])).toBe(true);
        if (t.id === 'max-product') expect((input[0] as number[]).every((x) => Math.abs(x) <= 4) && (input[0] as number[]).length <= 25).toBe(true);
        if (t.id === 'min-add-valid') expect(/^[()]*$/.test(input[0] as string)).toBe(true);
      }
    }
  });
  it('the distribution parameter really shapes the data', () => {
    const t = templateById('sort-array'); const r = rng(1);
    const gen = (distribution: ChallengeParams['distribution']) => t.random(r, 30, { ...DEFAULT_PARAMS, distribution })[0] as number[];
    expect(gen('equal').every((x, _, a) => x === a[0])).toBe(true);
    expect(new Set(gen('duplicates')).size).toBeLessThanOrEqual(3);
    const s = gen('sorted'); expect(s.every((x, i) => i === 0 || s[i - 1]! <= x)).toBe(true);
    const rv = gen('reversed'); expect(rv.every((x, i) => i === 0 || rv[i - 1]! >= x)).toBe(true);
  });
  it('edge cases can be switched off, and stress cases are included only on request', () => {
    const t = templateById('longest-run');
    expect(buildSuite(t, 1, { ...DEFAULT_PARAMS, edgeCases: false, stress: false }).tests.length).toBe(6);
    const withStress = buildSuite(t, 1, { ...DEFAULT_PARAMS, edgeCases: false, stress: true });
    expect(withStress.names.at(-1)).toContain('stress'); expect(((withStress.tests.at(-1)!.input as number[][])[0]!).length).toBeGreaterThanOrEqual(500);
  });
});

describe('validators check properties, not one exact output', () => {
  it('sorting: rejects wrong order, dropped/extra/changed elements, accepts the sorted multiset', () => {
    const v = templateById('sort-array').validate!; const input = [[3, 1, 2, 1]];
    expect(v(input, [1, 1, 2, 3])).toBe(true);
    for (const bad of [[3, 1, 2, 1], [1, 2, 3], [1, 1, 2, 3, 3], [1, 1, 2, 4], [1, 2, 1, 3]]) expect(v(input, bad)).not.toBe(true);
  });
  it('pair sum: accepts every valid pair (any order of indices), rejects invalid ones', () => {
    const v = templateById('find-pair').validate!; const input = [[2, 7, 11, 15, 7], 14];
    expect(v(input, [1, 4])).toBe(true); expect(v(input, [4, 1])).toBe(true);
    for (const bad of [[1, 1], [0, 1], [5, 0], [-1, 2], []]) expect(v(input, bad)).not.toBe(true);
  });
});

describe('mutation engine', () => {
  it('every template offers bugs; together they cover all the main categories; mutants parse; the reference is untouched', () => {
    const cats = new Set<string>();
    for (const t of TEMPLATES) {
      const c = mutationCandidates(t.ref); expect(c.length, t.id).toBeGreaterThanOrEqual(3);
      for (const m of c) { cats.add(m.category); const code = applyMutation(t.ref, m); expect(code).not.toBe(t.ref); expect(t.ref.slice(m.start, m.end)).toBe(m.original); expect(m.line).toBeGreaterThanOrEqual(1); expect(m.description.length).toBeGreaterThan(5); expect(parses(code), `${t.id}: ${m.description}`).toBe(true); }
    }
    expect([...cats].sort()).toEqual(['comparison', 'initial value', 'logic operator', 'loop boundary', 'missing guard / base case', 'off-by-one', 'state update'].sort());
  });
  it('candidate order depends only on the seed', () => {
    const c = mutationCandidates(templateById('lower-bound').ref);
    expect(orderCandidates(c, 3).map((m) => m.start)).toEqual(orderCandidates(c, 3).map((m) => m.start));
    expect(orderCandidates(c, 3).map((m) => m.start)).not.toEqual(orderCandidates(c, 4).map((m) => m.start));
  });
});

describe('end to end in the sandbox, for every template', () => {
  for (const t of TEMPLATES) {
    it(`${t.id}: the reference is accepted, the starter is rejected, and a real bug is injected that the reference fixes`, async () => {
      const suite = buildSuite(t, 1, { ...DEFAULT_PARAMS, stress: true });
      const ok = await runChallenge(t, suite, t.ref, 'typescript'); expect(ok.status, `${t.id}: ${ok.message} ${ok.results.find((r) => r.status !== 'passed')?.error ?? ''}`).toBe('ACCEPTED');
      expect(ok.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
      const starter = await runChallenge(t, suite, t.starter, 'typescript'); expect(starter.status).not.toBe('ACCEPTED');
      const mutant = await pickMutant(t, suite, 1);
      expect(mutant, `${t.id} produced no mutant`).not.toBeNull();
      expect(mutant!.failing).toBeGreaterThan(0); expect(mutant!.code).not.toBe(t.ref);
      const bad = await runChallenge(t, suite, mutant!.code, 'typescript'); expect(bad.status).not.toBe('ACCEPTED'); expect(['COMPILE_ERROR', 'INTERNAL_ERROR']).not.toContain(bad.status);
      // the Detective can analyse a failing generated challenge without crashing
      expect(() => diagnose({ code: mutant!.code, spec: specOf(t), run: bad })).not.toThrow();
    }, 120_000);
  }
  it('the checker message tells the learner which property failed', async () => {
    const t = templateById('sort-array'); const suite = buildSuite(t, 2, DEFAULT_PARAMS);
    const run = await runChallenge(t, suite, t.starter, 'typescript');
    expect(run.results.find((r) => r.status === 'failed')!.error).toMatch(/ascending order|Elements differ|Length/);
    const pt = templateById('find-pair'); const pr = await runChallenge(pt, buildSuite(pt, 2, DEFAULT_PARAMS), 'function findPair(nums: number[], target: number): number[] { return [0, 0]; }', 'typescript');
    expect(pr.results.find((r) => r.status === 'failed')!.error).toContain('same index');
  }, 60_000);
  it('a mutant for a seed is reproducible', async () => {
    const t = templateById('longest-run'); const suite = buildSuite(t, 9, DEFAULT_PARAMS);
    const a = await pickMutant(t, suite, 9), b = await pickMutant(t, suite, 9); expect(a!.code).toBe(b!.code);
  }, 60_000);
});
