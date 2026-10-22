import { describe, expect, it } from 'vitest';
import { traceTest } from '../server/trace/run.ts';
import { instrument } from '../server/trace/instrument.ts';
import { getContent } from '../server/core/catalog.ts';
import type { ProblemSpec } from '../shared/types.ts';

const TWO_SUM = `function twoSum(nums: number[], target: number): number[] {
  const seen = new Map<number, number>();
  for (let i = 0; i < nums.length; i++) {
    const need = target - nums[i];
    if (seen.has(need)) return [seen.get(need)!, i];
    seen.set(nums[i], i);
  }
  return [];
}`;

describe('execution tracer', () => {
  it('records real statement steps, variables and the returned value for Two Sum', async () => {
    const c = getContent(1)!;
    const r = await traceTest({ code: TWO_SUM, spec: c.spec, test: { input: [[2, 7, 11, 15], 9], expected: [0, 1] } });
    expect(r.ok).toBe(true);
    expect(r.status).toBe('passed');
    const first = r.events[0]!;
    expect(first.k).toBe('call');
    const steps = r.events.filter((e) => e.k === 'step');
    expect(steps.length).toBeGreaterThan(4);
    // 'seen' is a Map and eventually contains 2 -> 0
    const last = [...steps].reverse().find((e) => e.k === 'step' && e.vars.seen)!;
    expect((last as { vars: Record<string, unknown> }).vars.seen).toEqual({ $: 'Map', entries: [[2, 0]] });
    const ret = r.events.find((e) => e.k === 'ret')!;
    expect((ret as { value: unknown }).value).toEqual([0, 1]);
    // line numbers refer to the editor source
    expect(steps.every((s) => s.line >= 2 && s.line <= 8)).toBe(true);
  });

  it('traces recursion with a call depth', async () => {
    const code = `function fib(n: number): number { if (n < 2) return n; return fib(n - 1) + fib(n - 2); }`;
    const spec: ProblemSpec = { kind: 'function', fn: 'fib', params: [{ name: 'n', type: 'number' }], returns: { type: 'number' }, compare: 'exact' };
    const r = await traceTest({ code, spec, test: { input: [4], expected: 3 } });
    expect(r.status).toBe('passed');
    const calls = r.events.filter((e) => e.k === 'call');
    expect(calls.length).toBe(9); // fib(4) makes 9 calls
    expect(Math.max(...r.events.map((e) => e.depth))).toBe(4);
  });

  it('still reports partial traces for infinite loops and marks them as truncated or timed out', async () => {
    const code = `function twoSum(nums: number[], target: number): number[] { let i = 0; while (true) { i++; } }`;
    const c = getContent(1)!;
    const r = await traceTest({ code, spec: c.spec, test: { input: [[1, 2], 3], expected: [0, 1] }, limits: { perTestMs: 500 } });
    expect(r.ok).toBe(true);
    expect(['timeout', 'error']).toContain(r.status);
    expect(r.truncated).toBe(true);
  });

  it('reports syntax errors without running anything', () => {
    expect(instrument('function f( {').failed).toBe(true);
  });
});
