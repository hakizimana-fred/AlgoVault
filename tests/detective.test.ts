import { describe, expect, it } from 'vitest';
import { diagnose } from '../server/learn/detective.ts';
import { runTests } from '../server/exec/run.ts';
import { getContent } from '../server/core/catalog.ts';
import type { ProblemSpec, RunResult, TestResult } from '../shared/types.ts';

async function diagnoseProblem(id: number, code: string, limits?: { perTestMs: number }) {
  const c = getContent(id)!;
  const run = await runTests({ language: 'typescript', code, spec: c.spec, tests: c.tests, limits, typeCheck: false });
  return { run, findings: diagnose({ code, spec: c.spec, run }) };
}
const rules = (f: { rule: string }[]) => f.map((x) => x.rule);

describe('Wrong Answer Detective (end to end through the sandbox)', () => {
  it('finds the classic Two Sum bug: storing before looking up', async () => {
    const { run, findings } = await diagnoseProblem(1, `function twoSum(nums: number[], target: number): number[] {
  const seen = new Map<number, number>();
  for (let i = 0; i < nums.length; i++) {
    seen.set(nums[i], i);
    const j = seen.get(target - nums[i]);
    if (j !== undefined) return [j, i];
  }
  return [];
}`);
    expect(run.status).toBe('WRONG_ANSWER');
    expect(rules(findings)).toContain('same-element-twice');
    expect(rules(findings)).toContain('map-write-before-read');
    expect(findings.find((f) => f.rule === 'same-element-twice')!.confidence).toBe('certain');
  });

  it('explains a runtime exception from its message', async () => {
    const { findings } = await diagnoseProblem(1, `function twoSum(nums: number[], target: number): number[] { return [nums[nums.length].toFixed(0) as any]; }`);
    expect(rules(findings)).toContain('null-deref');
  });

  it('flags a function that returns nothing', async () => {
    const { findings } = await diagnoseProblem(1, `function twoSum(nums: number[], target: number): number[] { const x = nums.length; }`);
    expect(rules(findings)).toContain('missing-return');
  });

  it('detects a loop that never updates its condition (timeout)', async () => {
    const { run, findings } = await diagnoseProblem(1, `function twoSum(nums: number[], target: number): number[] { let i = 0; while (i < nums.length) { if (nums[i] === -1) return [i, i]; } return []; }`, { perTestMs: 300 });
    expect(['TIME_LIMIT_EXCEEDED']).toContain(run.status);
    expect(rules(findings)).toContain('infinite-loop');
  });

  it('detects nested loops as the likely cause of a timeout only when the code has them', async () => {
    const { findings } = await diagnoseProblem(1, `function twoSum(nums: number[], target: number): number[] { for (let i = 0; i < nums.length; i++) for (let j = i + 1; j < nums.length; j++) { let k = 0; while (k < 3e6) k++; if (nums[i] + nums[j] === target) return [i, j]; } return []; }`, { perTestMs: 200 });
    expect(rules(findings)).toContain('quadratic-loops');
  });

  it('reports nothing for an accepted run', async () => {
    const { run, findings } = await diagnoseProblem(1, `function twoSum(nums: number[], target: number): number[] { const m = new Map<number, number>(); for (let i = 0; i < nums.length; i++) { const j = m.get(target - nums[i]); if (j !== undefined) return [j, i]; m.set(nums[i], i); } return []; }`);
    expect(run.status).toBe('ACCEPTED');
    expect(findings).toEqual([]);
  });

  it('syntax errors are explained as such', async () => {
    const { findings } = await diagnoseProblem(1, `function twoSum(nums: number[], target: number): number[] { return [; }`);
    expect(findings[0]!.rule).toBe('syntax-error');
  });
});

// Synthetic results: precise control over the evidence
const T = (index: number, input: unknown, expected: unknown, actual: unknown, status: TestResult['status'] = 'failed'): TestResult => ({ index, status, input, expected, actual });
const mkRun = (results: TestResult[], status: RunResult['status'] = 'WRONG_ANSWER'): Pick<RunResult, 'status' | 'results' | 'message' | 'diagnostics' | 'passed' | 'total'> =>
  ({ status, results, diagnostics: [], passed: results.filter((r) => r.status === 'passed').length, total: results.length });
const spec: ProblemSpec = { kind: 'function', fn: 'f', params: [], returns: { type: 'number' }, compare: 'exact' };

describe('Detective rules on controlled evidence', () => {
  it('constant off-by-one in numeric answers', () => {
    const f = diagnose({ code: 'function f(){}', spec, run: mkRun([T(0, [[1]], 3, 4), T(1, [[2]], 5, 6)]) });
    expect(f[0]!.rule).toBe('off-by-one-result');
    expect(f[0]!.confidence).toBe('likely');
  });
  it('a single off-by-one is only "possible"', () => {
    const f = diagnose({ code: 'function f(){}', spec, run: mkRun([T(0, [[1]], 3, 2)]) });
    expect(f.find((x) => x.rule === 'off-by-one-result')!.confidence).toBe('possible');
  });
  it('missing last element', () => {
    const f = diagnose({ code: 'function f(){}', spec, run: mkRun([T(0, [[1]], [1, 2, 3], [1, 2])]) });
    expect(rules(f)).toContain('missing-last');
  });
  it('edge-case correlation uses passing and failing inputs', () => {
    const f = diagnose({ code: 'function f(){}', spec, run: mkRun([T(0, [[1, 2]], 3, 3, 'passed'), T(1, [[]], 0, 1), T(2, [[], 4], 0, 2)]) });
    const c = f.find((x) => x.rule === 'edge-case-correlation')!;
    expect(c.symptom).toContain('an empty array');
    expect(c.confidence).toBe('likely');
  });
  it('infrastructure failures are never labelled as algorithm mistakes', () => {
    const f = diagnose({ code: 'function f(){}', spec, run: { ...mkRun([], 'INTERNAL_ERROR'), message: 'Compiler crashed' } });
    expect(f[0]!.kind).toBe('infrastructure');
    expect(f.every((x) => x.kind === 'infrastructure')).toBe(true);
  });
  it('stack overflow is attributed to recursion; static rule notices a missing base case', () => {
    const code = 'function f(n){ return f(n - 1); }';
    const f = diagnose({ code, spec, run: mkRun([{ ...T(0, [5], 1, undefined, 'error'), error: 'RangeError: Maximum call stack size exceeded' }], 'RUNTIME_ERROR') });
    expect(rules(f)).toEqual(expect.arrayContaining(['stack-overflow', 'no-base-case']));
  });
  it('does not claim a cause when evidence is ambiguous', () => {
    const f = diagnose({ code: 'function f(){ return 1; }', spec, run: mkRun([T(0, [[1, 2]], 7, 1)]) });
    expect(f.every((x) => x.confidence !== 'certain' || x.rule === 'wrong-return-type' || x.rule === 'missing-return')).toBe(true);
  });
  it('bsearch rule: lo = mid with <= is flagged as likely non-terminating', () => {
    const code = 'function f(a, t){ let lo = 0, hi = a.length - 1; while (lo <= hi) { const mid = (lo + hi) >> 1; if (a[mid] < t) lo = mid; else hi = mid - 1; } return -1; }';
    const f = diagnose({ code, spec, run: mkRun([{ ...T(0, [[1], 2], -1, undefined, 'timeout'), error: 'Time limit exceeded' }], 'TIME_LIMIT_EXCEEDED') });
    expect(f.find((x) => x.rule === 'bsearch-no-progress')!.confidence).toBe('likely');
  });
});
