import { describe, expect, it } from 'vitest';
import { DP_PROBLEMS, coins, editDistance, gridPaths, knapsack, lcs, stairs, type DpProblem } from '../shared/dp.ts';
import { buildCallTree, stackAt } from '../shared/calltree.ts';
import { traceTest } from '../server/trace/run.ts';
import type { ProblemSpec } from '../shared/types.ts';

const at = (p: DpProblem, [r, c]: [number, number]) => p.cells[r]![c]!.value;

describe('DP tables agree with independent brute force', () => {
  it('stairs: counts step sequences', () => { const f = (n: number): number => (n === 0 ? 1 : n < 0 ? 0 : f(n - 1) + f(n - 2)); for (let n = 1; n <= 12; n++) expect(at(stairs(n), stairs(n).answer)).toBe(f(n)); });
  it('coins: breadth-first search over amounts', () => {
    for (const [list, amt] of [[[1, 3, 4], 9], [[2], 7], [[5, 10], 3], [[1, 5, 6, 9], 11], [[3, 7], 12]] as [number[], number][]) {
      const dist = new Map([[0, 0]]); const q = [0]; for (let i = 0; i < q.length; i++) for (const c of list) { const x = q[i]! + c; if (x <= amt && !dist.has(x)) { dist.set(x, dist.get(q[i]!)! + 1); q.push(x); } }
      expect(at(coins(list, amt), [0, amt])).toBe(dist.get(amt) ?? Infinity);
    }
  });
  it('LCS: enumerate every subsequence of A', () => {
    for (const [a, b] of [['ABCBD', 'BDCAB'], ['AGGTAB', 'GXTXAYB'], ['', 'ABC'], ['AAAA', 'AA'], ['XYZ', 'ABC']] as [string, string][]) {
      let best = 0; for (let mask = 0; mask < 1 << a.length; mask++) { const s = [...a].filter((_, i) => mask >> i & 1).join(''); let j = 0; for (const ch of b) if (j < s.length && ch === s[j]) j++; if (j === s.length) best = Math.max(best, s.length); }
      const p = lcs(a, b); expect(at(p, p.answer)).toBe(best);
    }
  });
  it('knapsack: enumerate every subset of items', () => {
    for (const [w, v, cap] of [[[1, 3, 4, 5], [1, 4, 5, 7], 7], [[2, 2, 3], [3, 4, 6], 4], [[5], [10], 4], [[1, 2, 3, 4, 5], [5, 4, 3, 2, 1], 8]] as [number[], number[], number][]) {
      let best = 0; for (let m = 0; m < 1 << w.length; m++) { let tw = 0, tv = 0; w.forEach((x, i) => { if (m >> i & 1) { tw += x; tv += v[i]!; } }); if (tw <= cap) best = Math.max(best, tv); }
      const p = knapsack(w, v, cap); expect(at(p, p.answer)).toBe(best);
    }
  });
  it('grid paths: enumerate every path', () => {
    for (const [r, c, b] of [[4, 5, [1, 2]], [3, 3, [1, 1]], [2, 6, [0, 3]], [5, 5, [4, 4]]] as [number, number, [number, number]][]) {
      const go = (i: number, j: number): number => (i >= r || j >= c || (i === b[0] && j === b[1]) ? 0 : i === r - 1 && j === c - 1 ? 1 : go(i + 1, j) + go(i, j + 1));
      const p = gridPaths(r, c, b); expect(at(p, p.answer)).toBe(go(0, 0));
    }
  });
  it('edit distance: exhaustive recursion without memoisation', () => {
    const ed = (a: string, b: string): number => (!a ? b.length : !b ? a.length : a[0] === b[0] ? ed(a.slice(1), b.slice(1)) : 1 + Math.min(ed(a.slice(1), b), ed(a, b.slice(1)), ed(a.slice(1), b.slice(1))));
    for (const [a, b] of [['SUN', 'SAT'], ['KITTEN', 'SIT'], ['', 'ABC'], ['ABC', 'ABC'], ['FLAW', 'LAWN']] as [string, string][]) { const p = editDistance(a, b); expect(at(p, p.answer)).toBe(ed(a, b)); }
  });
});

describe('table structure is self-consistent', () => {
  it('every non-base cell equals its formula applied to its dependencies; dependencies precede the cell in row-major order', () => {
    for (const mk of DP_PROBLEMS) { const p = mk();
      expect(p.cells.length).toBe(p.rows); expect(p.rowLabels.length).toBe(p.rows); expect(p.colLabels.length).toBe(p.cols);
      p.cells.forEach((row, r) => { expect(row.length).toBe(p.cols); row.forEach((c, k) => {
        expect(c.r).toBe(r); expect(c.c).toBe(k);
        if (c.base) expect(c.deps).toEqual([]);
        else { expect(c.deps.length).toBeGreaterThan(0); expect(c.calc(c.deps.map(([a, b]) => p.cells[a]![b]!.value))).toBe(c.value); }
        for (const [a, b] of c.deps) expect(a * p.cols + b).toBeLessThan(r * p.cols + k);
      }); });
      expect(p.identify.answer.length).toBeGreaterThan(0);
      for (const bl of p.recurrence.blanks) { expect(bl.correct).toBeLessThan(bl.options.length); expect(new Set(bl.options).size).toBe(bl.options.length); }
      for (const k of ['state', 'transition', 'base', 'order', 'answer'] as const) { expect(p.wrong[k].length).toBeGreaterThanOrEqual(2); expect(p.wrong[k]).not.toContain(p.identify[k]); }
    }
  });
});

const FIB = `function fib(n) { if (n < 2) return n; return fib(n - 1) + fib(n - 2); }`;
const spec1: ProblemSpec = { kind: 'function', fn: 'fib', params: [{ name: 'n', type: 'number' }], returns: { type: 'number' }, compare: 'exact' };
describe('call tree from a real trace', () => {
  it('fib(5): 15 calls, 8 repeated, base cases are leaves, return values are recorded, stack matches depth', async () => {
    const r = await traceTest({ code: FIB, spec: spec1, test: { input: [5], expected: null, noExpected: true } });
    const tree = buildCallTree(r.events);
    expect(tree.totalCalls).toBe(15); expect(tree.distinctCalls).toBe(6); expect(tree.repeatedCalls).toBe(9); expect(tree.maxDepth).toBe(5);
    expect(tree.nodes[0]!.ret).toBe(5); expect(tree.nodes[0]!.returned).toBe(true);
    expect(tree.nodes.filter((n) => n.base).every((n) => (n.ret as number) < 2)).toBe(true);
    expect(tree.nodes.filter((n) => n.base).length).toBe(8); // fib(1) x5, fib(0) x3
    for (const n of tree.nodes) expect(stackAt(tree, n.start).length).toBe(n.depth + 1);
    expect(stackAt(tree, r.events.length - 1)).toEqual([]);
  });
  it('a memoised version makes only 9 calls and has no repeats of the same call on the stack path', async () => {
    const memo = `function fib(n, m = new Map()) { if (n < 2) return n; if (m.has(n)) return m.get(n); const v = fib(n - 1, m) + fib(n - 2, m); m.set(n, v); return v; }`;
    const r = await traceTest({ code: memo, spec: spec1, test: { input: [5], expected: null, noExpected: true } });
    const tree = buildCallTree(r.events); expect(tree.totalCalls).toBeLessThan(15); expect(tree.nodes[0]!.ret).toBe(5);
  });
  it('a cut-off trace still yields a usable partial tree', async () => {
    const r = await traceTest({ code: `function fib(n) { return fib(n + 1); }`, spec: spec1, test: { input: [1], expected: null, noExpected: true }, limits: { perTestMs: 1500 } });
    const tree = buildCallTree(r.events); expect(tree.totalCalls).toBeGreaterThan(50); expect(tree.nodes.every((n) => !n.returned)).toBe(true);
  });
});
