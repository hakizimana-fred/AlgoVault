import { randomBytes } from 'node:crypto';
import type { Limits, ProblemSpec } from '../../shared/types.ts';
import type { ExperimentMeta, BenchPoint, BenchSeries } from '../../shared/complexity.ts';
import { compileTypeScript } from '../exec/compile.ts';
import { detectIsolation, isolationLabel, runSandboxed } from '../exec/sandbox.ts';

/**
 * Complexity Lab experiments. Every implementation is real code that runs in the sandbox on generated inputs;
 * nothing is simulated. Inputs are deterministic (seeded) so two runs measure the same work.
 */

interface Impl { id: string; name: string; time: string; space: string; code: string }
interface Experiment extends Omit<ExperimentMeta, 'impls'> { impls: Impl[]; gen: (n: number) => unknown[]; params: string[] }

function rng(seed: number): () => number { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
const randInts = (n: number, seed: number, max = 1_000_000): number[] => { const r = rng(seed); return Array.from({ length: n }, () => Math.floor(r() * max)); };

export const EXPERIMENTS: Experiment[] = [
  {
    id: 'two-sum', title: 'Two Sum: brute force vs hash map', blurb: 'Find two numbers that add up to a target. The pair is placed at the very end, which is the worst case for a scan.',
    sizes: [250, 500, 1000, 2000, 4000, 8000], signature: 'solve(nums: number[], target: number): number[]', unit: 'array length n', params: ['nums', 'target'],
    gen: (n) => { const nums = Array.from({ length: n }, (_, i) => i * 2); return [nums, nums[n - 2]! + nums[n - 1]!]; },
    impls: [
      { id: 'brute', name: 'Brute force (all pairs)', time: 'O(n²)', space: 'O(1)', code: 'function solve(nums, target) { for (let i = 0; i < nums.length; i++) for (let j = i + 1; j < nums.length; j++) if (nums[i] + nums[j] === target) return [i, j]; return []; }' },
      { id: 'hash', name: 'One pass with a Map', time: 'O(n)', space: 'O(n)', code: 'function solve(nums, target) { const seen = new Map(); for (let i = 0; i < nums.length; i++) { const j = seen.get(target - nums[i]); if (j !== undefined) return [j, i]; seen.set(nums[i], i); } return []; }' },
    ],
  },
  {
    id: 'search', title: 'Searching: linear scan vs binary search', blurb: 'Look up 2000 values in a sorted array (all present, near the end for the scan). Binary search needs sorted input.',
    sizes: [1000, 2000, 4000, 8000, 16000, 32000], signature: 'solve(sorted: number[], queries: number[]): number', unit: 'array length n (2000 lookups each)', params: ['sorted', 'queries'],
    gen: (n) => { const a = Array.from({ length: n }, (_, i) => i * 3); const q = Array.from({ length: 2000 }, (_, i) => a[n - 1 - (i % Math.min(n, 50))]!); return [a, q]; },
    impls: [
      { id: 'linear', name: 'Linear scan', time: 'O(n) per lookup', space: 'O(1)', code: 'function solve(a, qs) { let found = 0; for (const q of qs) { for (let i = 0; i < a.length; i++) if (a[i] === q) { found++; break; } } return found; }' },
      { id: 'binary', name: 'Binary search', time: 'O(log n) per lookup', space: 'O(1)', code: 'function solve(a, qs) { let found = 0; for (const q of qs) { let lo = 0, hi = a.length - 1; while (lo <= hi) { const mid = lo + ((hi - lo) >> 1); if (a[mid] === q) { found++; break; } if (a[mid] < q) lo = mid + 1; else hi = mid - 1; } } return found; }' },
    ],
  },
  {
    id: 'sorting', title: 'Sorting: bubble sort vs merge sort vs built-in', blurb: 'Sort a seeded random array. Bubble sort is quadratic, merge sort is O(n log n); Array.prototype.sort is the engine’s own implementation.',
    sizes: [500, 1000, 2000, 4000, 8000], signature: 'solve(a: number[]): number[]', unit: 'array length n', params: ['a'],
    gen: (n) => [randInts(n, 7)],
    impls: [
      { id: 'bubble', name: 'Bubble sort', time: 'O(n²)', space: 'O(1)', code: 'function solve(a) { a = a.slice(); for (let i = 0; i < a.length; i++) { let swapped = false; for (let j = 0; j + 1 < a.length - i; j++) if (a[j] > a[j + 1]) { const t = a[j]; a[j] = a[j + 1]; a[j + 1] = t; swapped = true; } if (!swapped) break; } return a; }' },
      { id: 'merge', name: 'Merge sort', time: 'O(n log n)', space: 'O(n)', code: 'function solve(a) { const ms = (x) => { if (x.length < 2) return x; const m = x.length >> 1, l = ms(x.slice(0, m)), r = ms(x.slice(m)); const out = []; let i = 0, j = 0; while (i < l.length && j < r.length) out.push(l[i] <= r[j] ? l[i++] : r[j++]); while (i < l.length) out.push(l[i++]); while (j < r.length) out.push(r[j++]); return out; }; return ms(a); }' },
      { id: 'builtin', name: 'Array.prototype.sort', time: 'O(n log n)', space: 'O(n)', code: 'function solve(a) { return a.slice().sort((x, y) => x - y); }' },
    ],
  },
  {
    id: 'duplicates', title: 'Contains Duplicate: three approaches', blurb: 'Distinct values (the worst case: no early exit). Nested loops vs sort-then-scan vs a Set.',
    sizes: [500, 1000, 2000, 4000, 8000], signature: 'solve(a: number[]): boolean', unit: 'array length n', params: ['a'],
    gen: (n) => { const a = Array.from({ length: n }, (_, i) => i); const r = rng(11); for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; } return [a]; },
    impls: [
      { id: 'nested', name: 'Nested loops', time: 'O(n²)', space: 'O(1)', code: 'function solve(a) { for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) if (a[i] === a[j]) return true; return false; }' },
      { id: 'sort', name: 'Sort, then compare neighbours', time: 'O(n log n)', space: 'O(n)', code: 'function solve(a) { const s = a.slice().sort((x, y) => x - y); for (let i = 1; i < s.length; i++) if (s[i] === s[i - 1]) return true; return false; }' },
      { id: 'set', name: 'Set', time: 'O(n)', space: 'O(n)', code: 'function solve(a) { const s = new Set(); for (const x of a) { if (s.has(x)) return true; s.add(x); } return false; }' },
    ],
  },
  {
    id: 'fibonacci', title: 'Fibonacci: naive recursion vs memoization', blurb: 'fib(n) for n = 20…32. The naive version recomputes the same subproblems; the memoized one computes each once. (Naive growth is about 1.6ⁿ, which is within O(2ⁿ).)',
    sizes: [20, 22, 24, 26, 28, 30, 32], signature: 'solve(n: number): number', unit: 'n (the argument itself)', params: ['n'],
    gen: (n) => [n],
    impls: [
      { id: 'naive', name: 'Naive recursion', time: 'O(2ⁿ)', space: 'O(n)', code: 'function solve(n) { return n < 2 ? n : solve(n - 1) + solve(n - 2); }' },
      { id: 'memo', name: 'Memoized recursion', time: 'O(n)', space: 'O(n)', code: 'function solve(n) { const m = new Map(); const f = (k) => { if (k < 2) return k; if (m.has(k)) return m.get(k); const v = f(k - 1) + f(k - 2); m.set(k, v); return v; }; return f(n); }' },
    ],
  },
  {
    id: 'enumeration', title: 'Exponential and factorial growth', blurb: 'Count all subsets of n items (2ⁿ) and all orderings of n items (n!). Small n already gets large; this is why brute-force enumeration has hard limits.',
    sizes: [4, 5, 6, 7, 8, 9], signature: 'solve(n: number): number', unit: 'n items (subsets run on n + 8 items so both curves are measurable)', params: ['n'],
    gen: (n) => [n],
    impls: [
      { id: 'subsets', name: 'All subsets (runs at n + 8)', time: 'O(2ⁿ)', space: 'O(n)', code: 'function solve(n) { n += 8; let count = 0; const go = (i) => { if (i === n) { count++; return; } go(i + 1); go(i + 1); }; go(0); return count; }' },
      { id: 'perms', name: 'All permutations', time: 'O(n!)', space: 'O(n)', code: 'function solve(n) { let count = 0; const used = new Array(n).fill(false); const go = (k) => { if (k === n) { count++; return; } for (let i = 0; i < n; i++) if (!used[i]) { used[i] = true; go(k + 1); used[i] = false; } }; go(0); return count; }' },
    ],
  },
  {
    id: 'amortized', title: 'Amortized cost: push vs unshift', blurb: 'Add n items to an array. push is O(1) amortized (occasional resizing is paid for by many cheap pushes); unshift moves every existing element, so n of them cost O(n²) in total.',
    sizes: [2500, 5000, 10000, 20000, 40000], signature: 'solve(n: number): number', unit: 'n insertions', params: ['n'],
    gen: (n) => [n],
    impls: [
      { id: 'push', name: 'push × n', time: 'O(n) total, O(1) amortized each', space: 'O(n)', code: 'function solve(n) { const a = []; for (let i = 0; i < n; i++) a.push(i); return a.length; }' },
      { id: 'unshift', name: 'unshift × n', time: 'O(n²) total', space: 'O(n)', code: 'function solve(n) { const a = []; for (let i = 0; i < n; i++) a.unshift(i); return a.length; }' },
    ],
  },
];

export function experimentMeta(): ExperimentMeta[] {
  return EXPERIMENTS.map(({ id, title, blurb, sizes, signature, unit, impls }) => ({ id, title, blurb, sizes, signature, unit, impls: impls.map(({ id: i, name, time, space }) => ({ id: i, name, time, space })) }));
}

const REPEATS = 3;
const LIMITS: Limits = { perTestMs: 4000, totalMs: 45000, memoryMb: 512, outputKb: 64 };

async function runOne(js: string, exp: Experiment, sizes: number[]): Promise<BenchPoint[]> {
  const spec: ProblemSpec = { kind: 'function', fn: 'solve', params: exp.params.map((name) => ({ name, type: 'any' })), returns: { type: 'any' }, compare: 'exact' };
  const tests = sizes.flatMap((n) => Array.from({ length: REPEATS }, () => ({ input: exp.gen(n), expected: null, noExpected: true })));
  const nonce = randomBytes(12).toString('hex') + ':';
  const times = new Map<number, number[]>(); const status = new Map<number, string>(); const errors = new Map<number, string>();
  let fatal = '';
  const out = await runSandboxed({
    stdin: JSON.stringify({ nonce, code: js, spec, tests, limits: LIMITS }),
    memoryMb: LIMITS.memoryMb, wallMs: LIMITS.totalMs + 2000, maxOutputBytes: 2_000_000,
    onLine: (line) => {
      if (!line.startsWith(nonce)) return;
      try {
        const r = JSON.parse(line.slice(nonce.length)) as { t: string; index?: number; status?: string; durationMs?: number; error?: string; message?: string };
        if (r.t === 'fatal') fatal = r.message ?? 'failed to load';
        if (r.t === 'test' && r.index !== undefined) {
          const n = sizes[Math.floor(r.index / REPEATS)]!;
          if (r.status === 'ran' && r.durationMs !== undefined) (times.get(n) ?? times.set(n, []).get(n)!).push(r.durationMs);
          else { status.set(n, r.status ?? 'error'); if (r.error) errors.set(n, r.error.split('\n')[0]!); }
        }
      } catch { /* ignore */ }
    },
  });
  if (fatal) throw new Error(fatal);
  return sizes.map((n): BenchPoint => {
    const t = times.get(n);
    if (t && t.length === REPEATS) return { n, ms: Math.min(...t), medianMs: [...t].sort((a, b) => a - b)[1]!, status: 'ok' };
    return { n, ms: null, medianMs: null, status: status.get(n) === 'timeout' || out.wallTimedOut ? 'timeout' : 'error', error: errors.get(n) };
  });
}

export interface BenchRequest { experiment: string; impls?: string[]; custom?: { name: string; code: string } }
export interface BenchOutput { experiment: string; series: BenchSeries[]; isolation: string; repeats: number; notes: string[] }

export async function runBenchmark(req: BenchRequest): Promise<BenchOutput> {
  const exp = EXPERIMENTS.find((e) => e.id === req.experiment);
  if (!exp) throw new Error(`Unknown experiment ${req.experiment}`);
  const chosen = exp.impls.filter((i) => !req.impls || req.impls.includes(i.id));
  const series: BenchSeries[] = [];
  for (const impl of chosen) series.push({ id: impl.id, name: impl.name, claimedTime: impl.time, claimedSpace: impl.space, points: await runOne(impl.code, exp, exp.sizes) });
  if (req.custom) {
    const c = compileTypeScript(req.custom.code.slice(0, 20000), { typeCheck: false });
    if (c.failed) throw new Error(`Your code has a syntax error: ${c.diagnostics[0]?.message ?? ''} (line ${c.diagnostics[0]?.line ?? '?'})`);
    series.push({ id: 'custom', name: req.custom.name.slice(0, 40) || 'Your code', claimedTime: 'unknown — that is what you are testing', claimedSpace: '', points: await runOne(c.js, exp, exp.sizes) });
  }
  return {
    experiment: exp.id, series, isolation: isolationLabel(detectIsolation()), repeats: REPEATS,
    notes: [
      `Each point is the fastest of ${REPEATS} runs of the same input, timed inside the sandbox with a high-resolution clock (start-up excluded).`,
      'Absolute times depend on this machine, the JavaScript engine’s optimizer and the input. Only the shape of the curve is meaningful.',
      'A handful of sizes cannot prove an asymptotic class. They are consistent (or not) with the one you predicted.',
    ],
  };
}
