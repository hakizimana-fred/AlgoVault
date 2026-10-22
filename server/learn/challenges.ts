import ts from 'typescript';
import type { Comparator, Language, ProblemSpec, RunResult, TestCase } from '../../shared/types.ts';
import { runTests } from '../exec/run.ts';
import { applyMutation, mutationCandidates, orderCandidates, parses, type Mutation } from './mutate.ts';

/**
 * Offline challenge generator. Every challenge comes from a verified template: a reference implementation, a seeded
 * input generator (size / values / distribution / edge cases / stress), and a validator for problems with several
 * valid outputs. Expected outputs are computed by the reference, never by any model. These are NOT LeetCode problems.
 */

export type Distribution = 'random' | 'sorted' | 'reversed' | 'duplicates' | 'equal';
/** stressSize: size of the large case; 0 = automatic (20 x size, at least 500), always capped by the template */
export interface ChallengeParams { size: number; range: number; distribution: Distribution; edgeCases: boolean; stress: boolean; stressSize: number }
export const DEFAULT_PARAMS: ChallengeParams = { size: 12, range: 50, distribution: 'random', edgeCases: true, stress: true, stressSize: 0 };
export const DISTRIBUTIONS: Distribution[] = ['random', 'sorted', 'reversed', 'duplicates', 'equal'];

export function clampParams(raw: Partial<Record<keyof ChallengeParams, unknown>> = {}): ChallengeParams {
  const num = (v: unknown, lo: number, hi: number, d: number) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  return {
    size: num(raw.size, 1, 500, DEFAULT_PARAMS.size), range: num(raw.range, 1, 1_000_000, DEFAULT_PARAMS.range),
    distribution: DISTRIBUTIONS.includes(raw.distribution as Distribution) ? (raw.distribution as Distribution) : DEFAULT_PARAMS.distribution,
    edgeCases: raw.edgeCases === undefined ? true : raw.edgeCases === true, stress: raw.stress === undefined ? true : raw.stress === true,
    stressSize: num(raw.stressSize, 0, 1_000_000, 0),
  };
}

export function rng(seed: number): () => number { let s = (seed >>> 0) || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
type R = () => number;
const ri = (r: R, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));

/** An array of n integers in [lo, hi] shaped by the distribution. */
export function genArray(r: R, n: number, p: ChallengeParams, lo = -p.range, hi = p.range): number[] {
  let a: number[];
  if (p.distribution === 'equal') { const v = ri(r, lo, hi); a = new Array<number>(n).fill(v); }
  else if (p.distribution === 'duplicates') { const pool = [ri(r, lo, hi), ri(r, lo, hi), ri(r, lo, hi)]; a = Array.from({ length: n }, () => pool[ri(r, 0, 2)]!); }
  else a = Array.from({ length: n }, () => ri(r, lo, hi));
  if (p.distribution === 'sorted') a.sort((x, y) => x - y);
  if (p.distribution === 'reversed') a.sort((x, y) => y - x);
  return a;
}

export interface Template {
  id: string; title: string; difficulty: 'Easy' | 'Medium'; skill: string;
  statement: (p: ChallengeParams) => string;
  fn: string; params: { name: string; type: string }[]; returns: string; compare: Comparator; checker?: string;
  /** which generator parameters this template actually uses */
  uses: (keyof ChallengeParams)[];
  /** properties checked by the validator, or notes on how the output is compared */
  properties: string[];
  starter: string;
  /** correct implementation, TypeScript; also the source of injected bugs */
  ref: string;
  edges: (p: ChallengeParams) => { name: string; input: unknown[] }[];
  random: (r: R, n: number, p: ChallengeParams) => unknown[];
  /** the largest size used for the stress case */
  stressMax: number;
  /** in-process validator for outputs of 'custom' templates (the harness has the same logic) */
  validate?: (input: unknown[], output: unknown) => true | string;
}

const compileRef = (src: string, fn: string): ((...a: unknown[]) => unknown) => {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  return new Function(`${js}\nreturn ${fn};`)() as (...a: unknown[]) => unknown;
};

const sortedArr = (r: R, n: number, p: ChallengeParams) => genArray(r, n, p).sort((a, b) => a - b);

function randomBrackets(r: R, n: number): string {
  const open = '([{', close = ')]}'; const stack: number[] = []; let s = '';
  while (s.length < n) { if (stack.length && (r() < 0.5 || s.length + stack.length >= n)) s += close[stack.pop()!]; else if (s.length + stack.length + 2 <= n) { const k = ri(r, 0, 2); stack.push(k); s += open[k]; } else break; }
  while (stack.length) s += close[stack.pop()!];
  return s;
}
function corrupt(r: R, s: string): string {
  if (!s) return ')';
  const mode = ri(r, 0, 2); const i = ri(r, 0, s.length - 1);
  if (mode === 0) return s.slice(0, i) + s.slice(i + 1); // drop a character
  if (mode === 1) return s.slice(0, i) + ('([{)]}'[ri(r, 0, 5)]!) + s.slice(i + 1); // replace one
  return s + '([{'[ri(r, 0, 2)]; // leave one open
}

export const TEMPLATES: Template[] = [
  {
    id: 'sort-array', title: 'Sort an array', difficulty: 'Easy', skill: 'array traversal',
    statement: () => 'Return a NEW array with the same numbers in ascending order. Do not use the built-in sort; write the algorithm yourself. The input may contain duplicates and negative numbers.',
    fn: 'sortArray', params: [{ name: 'nums', type: 'number[]' }], returns: 'number[]', compare: 'custom', checker: 'sortedPermutation', uses: ['size', 'range', 'distribution', 'edgeCases', 'stress'],
    properties: ['the output is in ascending order', 'the output has the same length as the input', 'the output contains exactly the same elements (as a multiset)'],
    starter: 'function sortArray(nums: number[]): number[] {\n  // return a new array containing the numbers of nums in ascending order\n  return nums.slice();\n}\n',
    ref: 'function sortArray(nums: number[]): number[] {\n  const a = nums.slice();\n  for (let i = 1; i < a.length; i++) {\n    const x = a[i];\n    let j = i - 1;\n    while (j >= 0 && a[j] > x) {\n      a[j + 1] = a[j];\n      j--;\n    }\n    a[j + 1] = x;\n  }\n  return a;\n}\n',
    edges: () => [{ name: 'empty', input: [[]] }, { name: 'single element', input: [[7]] }, { name: 'already sorted', input: [[1, 2, 3, 4]] }, { name: 'reverse sorted', input: [[5, 4, 3, 2, 1]] }, { name: 'all equal', input: [[2, 2, 2]] }, { name: 'negatives and duplicates', input: [[3, -1, 3, 0, -1]] }],
    random: (r, n, p) => [genArray(r, n, p)], stressMax: 3000,
    validate: (input, out) => { const a = out as number[]; const inp = input[0] as number[]; if (!Array.isArray(a) || a.length !== inp.length) return 'length'; for (let i = 1; i < a.length; i++) if (a[i - 1]! > a[i]!) return 'order'; const w = [...inp].sort((x, y) => x - y); return w.every((v, i) => v === a[i]) || 'elements'; },
  },
  {
    id: 'lower-bound', title: 'First position not smaller than a target', difficulty: 'Medium', skill: 'binary search boundaries',
    statement: () => 'Given numbers in non-decreasing order and a target, return the index of the first number that is greater than or equal to the target, or the length of the array if there is none. Aim for O(log n).',
    fn: 'lowerBound', params: [{ name: 'nums', type: 'number[]' }, { name: 'target', type: 'number' }], returns: 'number', compare: 'exact', uses: ['size', 'range', 'distribution', 'edgeCases', 'stress'],
    properties: ['compared exactly with the reference answer', 'duplicates: the FIRST qualifying index must be returned', 'targets below, inside, between and above the values are all generated'],
    starter: 'function lowerBound(nums: number[], target: number): number {\n  // index of the first element >= target, or nums.length if none\n  return -1;\n}\n',
    ref: 'function lowerBound(nums: number[], target: number): number {\n  let lo = 0;\n  let hi = nums.length;\n  while (lo < hi) {\n    const mid = lo + Math.floor((hi - lo) / 2);\n    if (nums[mid] < target) {\n      lo = mid + 1;\n    } else {\n      hi = mid;\n    }\n  }\n  return lo;\n}\n',
    edges: () => [{ name: 'empty array', input: [[], 5] }, { name: 'target below everything', input: [[2, 4, 6], 1] }, { name: 'target above everything', input: [[2, 4, 6], 9] }, { name: 'target equals first', input: [[2, 4, 6], 2] }, { name: 'target equals last', input: [[2, 4, 6], 6] }, { name: 'duplicates of the target', input: [[1, 3, 3, 3, 5], 3] }, { name: 'target between values', input: [[1, 3, 5, 7], 4] }, { name: 'single element', input: [[5], 5] }],
    random: (r, n, p) => { const a = sortedArr(r, n, p); const t = r() < 0.5 && a.length ? a[ri(r, 0, a.length - 1)]! : ri(r, -p.range - 2, p.range + 2); return [a, t]; }, stressMax: 300000,
  },
  {
    id: 'find-pair', title: 'Find a pair with a given sum', difficulty: 'Easy', skill: 'hash-map operations',
    statement: () => 'Given unsorted integers and a target, return the positions [i, j] of two DIFFERENT entries whose values add up to the target. At least one such pair always exists; any valid pair is accepted.',
    fn: 'findPair', params: [{ name: 'nums', type: 'number[]' }, { name: 'target', type: 'number' }], returns: 'number[]', compare: 'custom', checker: 'pairSum', uses: ['size', 'range', 'distribution', 'edgeCases', 'stress'],
    properties: ['two indices in range', 'the two indices are different', 'the values at those indices add up to the target (any valid pair is accepted)'],
    starter: 'function findPair(nums: number[], target: number): number[] {\n  // return [i, j] with i !== j and nums[i] + nums[j] === target\n  return [];\n}\n',
    ref: 'function findPair(nums: number[], target: number): number[] {\n  const seen = new Map<number, number>();\n  for (let i = 0; i < nums.length; i++) {\n    const j = seen.get(target - nums[i]);\n    if (j !== undefined) {\n      return [j, i];\n    }\n    seen.set(nums[i], i);\n  }\n  return [];\n}\n',
    edges: () => [{ name: 'two elements', input: [[3, 4], 7] }, { name: 'element is its own half', input: [[3, 2, 4], 6] }, { name: 'duplicates form the pair', input: [[3, 3], 6] }, { name: 'zeros', input: [[0, 4, 0], 0] }, { name: 'negatives', input: [[-3, 4, 3, 90], 0] }],
    random: (r, n, p) => {
      if (n >= 1000) { // large case with exactly one solution, at the very end, so that checking pairs in order cannot get lucky
        const a = Array.from({ length: n - 2 }, () => 3 * ri(r, 0, 300_000) + 1); const partner = 3 * ri(r, 0, 300_000) + 1; const x = 3 * ri(r, 0, 300_000) + 2;
        return [[...a, partner, x], partner + x];
      }
      const a = genArray(r, Math.max(2, n), p); const i = ri(r, 0, a.length - 1); let j = ri(r, 0, a.length - 1); if (j === i) j = (i + 1) % a.length; return [a, a[i]! + a[j]!];
    }, stressMax: 200000,
    validate: (input, out) => { const [nums, target] = input as [number[], number]; const o = out as number[]; return Array.isArray(o) && o.length === 2 && o[0] !== o[1] && nums[o[0]!] !== undefined && nums[o[1]!] !== undefined && nums[o[0]!]! + nums[o[1]!]! === target ? true : 'invalid pair'; },
  },
  {
    id: 'max-subarray', title: 'Best contiguous stretch', difficulty: 'Medium', skill: 'dynamic programming',
    statement: () => 'Given a non-empty list of integers (possibly all negative), return the largest sum of any contiguous, non-empty stretch of it.',
    fn: 'maxSubarray', params: [{ name: 'nums', type: 'number[]' }], returns: 'number', compare: 'exact', uses: ['size', 'range', 'distribution', 'edgeCases', 'stress'],
    properties: ['compared exactly', 'all-negative arrays must return the largest single element, not 0'],
    starter: 'function maxSubarray(nums: number[]): number {\n  // largest sum of a non-empty contiguous stretch\n  return 0;\n}\n',
    ref: 'function maxSubarray(nums: number[]): number {\n  let best = nums[0];\n  let cur = nums[0];\n  for (let i = 1; i < nums.length; i++) {\n    cur = Math.max(nums[i], cur + nums[i]);\n    best = Math.max(best, cur);\n  }\n  return best;\n}\n',
    edges: () => [{ name: 'single element', input: [[5]] }, { name: 'single negative', input: [[-4]] }, { name: 'all negative', input: [[-3, -1, -2]] }, { name: 'all positive', input: [[1, 2, 3]] }, { name: 'sign changes', input: [[-2, 1, -3, 4, -1, 2, 1, -5, 4]] }],
    random: (r, n, p) => [genArray(r, Math.max(1, n), p)], stressMax: 200000,
  },
  {
    id: 'rotate-right', title: 'Rotate to the right', difficulty: 'Easy', skill: 'array traversal',
    statement: () => 'Return a new array that is the input rotated to the right by k positions (the last k elements move to the front). k can be larger than the array length.',
    fn: 'rotateRight', params: [{ name: 'nums', type: 'number[]' }, { name: 'k', type: 'number' }], returns: 'number[]', compare: 'exact', uses: ['size', 'range', 'distribution', 'edgeCases', 'stress'],
    properties: ['compared exactly', 'k larger than the length wraps around', 'empty input returns an empty array'],
    starter: 'function rotateRight(nums: number[], k: number): number[] {\n  // rotate right by k and return a new array\n  return nums.slice();\n}\n',
    ref: 'function rotateRight(nums: number[], k: number): number[] {\n  const n = nums.length;\n  if (n === 0) return [];\n  const shift = k % n;\n  const out: number[] = new Array(n);\n  for (let i = 0; i < n; i++) {\n    out[(i + shift) % n] = nums[i];\n  }\n  return out;\n}\n',
    edges: () => [{ name: 'empty', input: [[], 3] }, { name: 'k = 0', input: [[1, 2, 3], 0] }, { name: 'k = length', input: [[1, 2, 3], 3] }, { name: 'k larger than length', input: [[1, 2, 3, 4, 5], 12] }, { name: 'single element', input: [[9], 4] }],
    random: (r, n, p) => [genArray(r, n, p), ri(r, 0, n * 3)], stressMax: 100000,
  },
  {
    id: 'merge-sorted', title: 'Merge two sorted lists', difficulty: 'Easy', skill: 'pointer manipulation',
    statement: () => 'Both input arrays are sorted in non-decreasing order. Return one sorted array containing all elements of both, in one pass (do not sort the result).',
    fn: 'mergeSorted', params: [{ name: 'a', type: 'number[]' }, { name: 'b', type: 'number[]' }], returns: 'number[]', compare: 'exact', uses: ['size', 'range', 'distribution', 'edgeCases', 'stress'],
    properties: ['compared exactly', 'either input may be empty', 'equal values from both arrays all appear'],
    starter: 'function mergeSorted(a: number[], b: number[]): number[] {\n  // merge two sorted arrays into one sorted array\n  return [];\n}\n',
    ref: 'function mergeSorted(a: number[], b: number[]): number[] {\n  const out: number[] = [];\n  let i = 0;\n  let j = 0;\n  while (i < a.length && j < b.length) {\n    if (a[i] <= b[j]) {\n      out.push(a[i]);\n      i++;\n    } else {\n      out.push(b[j]);\n      j++;\n    }\n  }\n  while (i < a.length) {\n    out.push(a[i]);\n    i++;\n  }\n  while (j < b.length) {\n    out.push(b[j]);\n    j++;\n  }\n  return out;\n}\n',
    edges: () => [{ name: 'both empty', input: [[], []] }, { name: 'first empty', input: [[], [1, 2]] }, { name: 'second empty', input: [[1, 2], []] }, { name: 'interleaved', input: [[1, 3, 5], [2, 4, 6]] }, { name: 'all of a before b', input: [[1, 2], [3, 4]] }, { name: 'equal values', input: [[2, 2], [2, 2, 2]] }],
    random: (r, n, p) => [sortedArr(r, n, p), sortedArr(r, Math.max(0, n + ri(r, -2, 2)), p)], stressMax: 100000,
  },
  {
    id: 'longest-run', title: 'Longest run of equal values', difficulty: 'Easy', skill: 'edge-case reasoning',
    statement: () => 'Return the length of the longest stretch of consecutive equal numbers in the array (0 for an empty array).',
    fn: 'longestRun', params: [{ name: 'nums', type: 'number[]' }], returns: 'number', compare: 'exact', uses: ['size', 'range', 'distribution', 'edgeCases', 'stress'],
    properties: ['compared exactly', 'a run at the very end must be counted', 'empty input returns 0'],
    starter: 'function longestRun(nums: number[]): number {\n  // length of the longest run of equal consecutive values\n  return 0;\n}\n',
    ref: 'function longestRun(nums: number[]): number {\n  if (nums.length === 0) return 0;\n  let best = 1;\n  let cur = 1;\n  for (let i = 1; i < nums.length; i++) {\n    if (nums[i] === nums[i - 1]) {\n      cur++;\n    } else {\n      cur = 1;\n    }\n    best = Math.max(best, cur);\n  }\n  return best;\n}\n',
    edges: () => [{ name: 'empty', input: [[]] }, { name: 'single', input: [[4]] }, { name: 'run at the end', input: [[1, 2, 2, 3, 3, 3]] }, { name: 'run at the start', input: [[5, 5, 5, 1, 2]] }, { name: 'no repeats', input: [[1, 2, 3, 4]] }, { name: 'all equal', input: [[7, 7, 7, 7]] }],
    random: (r, n, p) => [genArray(r, n, { ...p, range: Math.min(p.range, 3) })], stressMax: 100000,
  },
  {
    id: 'balanced-brackets', title: 'Balanced brackets', difficulty: 'Easy', skill: 'edge-case reasoning',
    statement: () => 'The text contains only ( ) [ ] { }. Return true if every opening bracket is closed by the same kind in the correct order.',
    fn: 'isBalanced', params: [{ name: 's', type: 'string' }], returns: 'boolean', compare: 'exact', uses: ['size', 'edgeCases', 'stress'],
    properties: ['compared exactly', 'both valid and corrupted strings are generated (a dropped, replaced or unclosed bracket)', 'the empty string is balanced'],
    starter: 'function isBalanced(s: string): boolean {\n  // true if the brackets are balanced and correctly nested\n  return false;\n}\n',
    ref: "function isBalanced(s: string): boolean {\n  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };\n  const stack: string[] = [];\n  for (const ch of s) {\n    if (ch === '(' || ch === '[' || ch === '{') {\n      stack.push(ch);\n    } else {\n      if (stack.length === 0 || stack[stack.length - 1] !== pairs[ch]) return false;\n      stack.pop();\n    }\n  }\n  return stack.length === 0;\n}\n",
    edges: () => [{ name: 'empty', input: [''] }, { name: 'one opener', input: ['('] }, { name: 'one closer', input: [')'] }, { name: 'wrong kind', input: ['(]'] }, { name: 'crossed', input: ['([)]'] }, { name: 'nested', input: ['{[()]}'] }],
    random: (r, n) => { const s = randomBrackets(r, n - (n % 2)); return [r() < 0.5 ? s : corrupt(r, s)]; }, stressMax: 200000,
  },
  {
    id: 'range-sums', title: 'Many range sums', difficulty: 'Medium', skill: 'complexity analysis',
    statement: () => 'Given an array and a list of queries [l, r] (0-based, inclusive on both ends), return the sum of the elements from l to r for each query. There can be many queries, so recomputing each sum from scratch is too slow.',
    fn: 'rangeSums', params: [{ name: 'nums', type: 'number[]' }, { name: 'queries', type: 'number[][]' }], returns: 'number[]', compare: 'exact', uses: ['size', 'range', 'distribution', 'edgeCases', 'stress'],
    properties: ['compared exactly', 'single-element ranges and the whole array are generated', 'the stress case has thousands of queries'],
    starter: 'function rangeSums(nums: number[], queries: number[][]): number[] {\n  // for each [l, r] return nums[l] + ... + nums[r]\n  return [];\n}\n',
    ref: 'function rangeSums(nums: number[], queries: number[][]): number[] {\n  const prefix: number[] = [0];\n  for (let i = 0; i < nums.length; i++) {\n    prefix.push(prefix[i] + nums[i]);\n  }\n  const out: number[] = [];\n  for (const [l, r] of queries) {\n    out.push(prefix[r + 1] - prefix[l]);\n  }\n  return out;\n}\n',
    edges: () => [{ name: 'single element', input: [[5], [[0, 0]]] }, { name: 'whole array', input: [[1, 2, 3, 4], [[0, 3]]] }, { name: 'negatives', input: [[-1, -2, 3], [[0, 1], [1, 2], [2, 2]]] }, { name: 'no queries', input: [[1, 2], []] }],
    random: (r, n, p) => { const a = genArray(r, Math.max(1, n), p); const q = Array.from({ length: Math.max(1, n) }, () => { const l = ri(r, 0, a.length - 1); return [l, ri(r, l, a.length - 1)]; }); return [a, q]; }, stressMax: 150000,
  },
  {
    id: 'count-ways', title: 'Ways to climb with 1, 2 or 3 steps', difficulty: 'Medium', skill: 'dynamic programming',
    statement: () => 'You climb n stairs taking 1, 2 or 3 steps at a time. Return the number of different sequences of steps that reach exactly the top (n = 0 has exactly one way: take no steps).',
    fn: 'countWays', params: [{ name: 'n', type: 'number' }], returns: 'number', compare: 'exact', uses: ['size', 'edgeCases'],
    properties: ['compared exactly', 'n is limited to 35 so answers stay exact in JavaScript numbers', 'recomputing subproblems makes the naive recursion time out for n ≥ 30'],
    starter: 'function countWays(n: number): number {\n  // number of step sequences (1, 2 or 3 at a time) that sum to n\n  return 0;\n}\n',
    ref: 'function countWays(n: number): number {\n  const dp: number[] = new Array(n + 1).fill(0);\n  dp[0] = 1;\n  for (let i = 1; i <= n; i++) {\n    dp[i] = dp[i - 1];\n    if (i >= 2) dp[i] += dp[i - 2];\n    if (i >= 3) dp[i] += dp[i - 3];\n  }\n  return dp[n];\n}\n',
    edges: () => [{ name: 'n = 0', input: [0] }, { name: 'n = 1', input: [1] }, { name: 'n = 2', input: [2] }, { name: 'n = 3', input: [3] }, { name: 'n = 4', input: [4] }],
    random: (r, n) => [n >= 30 ? Math.min(35, n) : ri(r, 0, Math.min(35, Math.max(1, n)))], stressMax: 35,
  },
  {
    id: 'count-pairs', title: 'Count pairs with a given sum', difficulty: 'Medium', skill: 'hash-map operations',
    statement: () => 'Given integers (duplicates allowed) and a target, return how many pairs of positions i < j have nums[i] + nums[j] equal to the target.',
    fn: 'countPairs', params: [{ name: 'nums', type: 'number[]' }, { name: 'target', type: 'number' }], returns: 'number', compare: 'exact', uses: ['size', 'range', 'distribution', 'edgeCases', 'stress'],
    properties: ['compared exactly', 'every pair of positions counts, including equal values', 'the stress case is large enough that checking all pairs times out'],
    starter: 'function countPairs(nums: number[], target: number): number {\n  // number of index pairs i < j with nums[i] + nums[j] === target\n  return 0;\n}\n',
    ref: 'function countPairs(nums: number[], target: number): number {\n  const seen = new Map<number, number>();\n  let count = 0;\n  for (let i = 0; i < nums.length; i++) {\n    count += seen.get(target - nums[i]) ?? 0;\n    seen.set(nums[i], (seen.get(nums[i]) ?? 0) + 1);\n  }\n  return count;\n}\n',
    edges: () => [{ name: 'empty', input: [[], 4] }, { name: 'single element', input: [[2], 4] }, { name: 'all equal', input: [[2, 2, 2], 4] }, { name: 'no pair', input: [[1, 2, 3], 10] }, { name: 'negatives and zero', input: [[-1, 1, 0, 0], 0] }],
    random: (r, n, p) => { const a = genArray(r, n, p); const t = a.length >= 2 && r() < 0.8 ? a[ri(r, 0, a.length - 1)]! + a[ri(r, 0, a.length - 1)]! : ri(r, -p.range, p.range); return [a, t]; }, stressMax: 100000,
  },
  {
    id: 'count-occurrences', title: 'Count occurrences in sorted data', difficulty: 'Medium', skill: 'binary search boundaries',
    statement: () => 'Given integers in non-decreasing order and a target, return how many times the target occurs. Aim for O(log n).',
    fn: 'countOccurrences', params: [{ name: 'nums', type: 'number[]' }, { name: 'target', type: 'number' }], returns: 'number', compare: 'exact', uses: ['size', 'range', 'distribution', 'edgeCases', 'stress'],
    properties: ['compared exactly', 'targets that are absent, first, last and repeated are generated'],
    starter: 'function countOccurrences(nums: number[], target: number): number {\n  // how many elements equal target (nums is sorted)\n  return 0;\n}\n',
    ref: 'function countOccurrences(nums: number[], target: number): number {\n  const lower = (x: number): number => {\n    let lo = 0;\n    let hi = nums.length;\n    while (lo < hi) {\n      const mid = lo + Math.floor((hi - lo) / 2);\n      if (nums[mid] < x) {\n        lo = mid + 1;\n      } else {\n        hi = mid;\n      }\n    }\n    return lo;\n  };\n  return lower(target + 1) - lower(target);\n}\n',
    edges: () => [{ name: 'empty', input: [[], 3] }, { name: 'absent', input: [[1, 2, 4], 3] }, { name: 'one occurrence', input: [[1, 2, 4], 2] }, { name: 'all equal the target', input: [[5, 5, 5], 5] }, { name: 'at the start and end', input: [[1, 1, 2, 3, 3], 3] }],
    random: (r, n, p) => { const a = sortedArr(r, n, { ...p, range: Math.min(p.range, Math.max(3, Math.floor(n / 3))) }); const t = r() < 0.7 && a.length ? a[ri(r, 0, a.length - 1)]! : ri(r, -p.range - 1, p.range + 1); return [a, t]; }, stressMax: 300000,
  },
  {
    id: 'count-ways-set', title: 'Ways to reach a total with allowed steps', difficulty: 'Medium', skill: 'dynamic programming',
    statement: () => 'You may take steps of the sizes listed in steps (any number of times, in any order). Return the number of different sequences of steps that add up to exactly n (n = 0 has one way: no steps).',
    fn: 'countWaysSet', params: [{ name: 'n', type: 'number' }, { name: 'steps', type: 'number[]' }], returns: 'number', compare: 'exact', uses: ['size', 'edgeCases'],
    properties: ['compared exactly', 'the order of steps matters (1+2 and 2+1 are different)', 'n is limited so answers stay exact'],
    starter: 'function countWaysSet(n: number, steps: number[]): number {\n  // number of ordered sequences of allowed steps that sum to n\n  return 0;\n}\n',
    ref: 'function countWaysSet(n: number, steps: number[]): number {\n  const dp: number[] = new Array(n + 1).fill(0);\n  dp[0] = 1;\n  for (let i = 1; i <= n; i++) {\n    for (const s of steps) {\n      if (i >= s) dp[i] += dp[i - s];\n    }\n  }\n  return dp[n];\n}\n',
    edges: () => [{ name: 'n = 0', input: [0, [1, 2]] }, { name: 'one step size', input: [6, [2]] }, { name: 'unreachable', input: [5, [2, 4]] }, { name: 'steps 1 and 2', input: [4, [1, 2]] }, { name: 'larger steps than n', input: [3, [4, 5]] }],
    random: (r, n) => { const k = ri(r, 1, 3); const steps = [...new Set(Array.from({ length: k }, () => ri(r, 1, 5)))]; return [n >= 25 ? 25 : ri(r, 0, Math.min(25, Math.max(2, n))), steps]; }, stressMax: 25,
  },
  {
    id: 'max-product', title: 'Best product of a contiguous stretch', difficulty: 'Medium', skill: 'dynamic programming',
    statement: () => 'Given a non-empty list of small integers (negative, zero and positive), return the largest product of any contiguous, non-empty stretch.',
    fn: 'maxProduct', params: [{ name: 'nums', type: 'number[]' }], returns: 'number', compare: 'exact', uses: ['size', 'edgeCases', 'stress'],
    properties: ['compared exactly', 'two negatives make a positive; zeros reset a stretch', 'values are small (random cases use −2…2) and lengths are at most 25, so products stay exact'],
    starter: 'function maxProduct(nums: number[]): number {\n  // largest product of a non-empty contiguous stretch\n  return 0;\n}\n',
    ref: 'function maxProduct(nums: number[]): number {\n  let best = nums[0];\n  let hi = nums[0];\n  let lo = nums[0];\n  for (let i = 1; i < nums.length; i++) {\n    const a = hi * nums[i];\n    const b = lo * nums[i];\n    hi = Math.max(nums[i], a, b);\n    lo = Math.min(nums[i], a, b);\n    best = Math.max(best, hi);\n  }\n  return best;\n}\n',
    edges: () => [{ name: 'single positive', input: [[3]] }, { name: 'single negative', input: [[-2]] }, { name: 'zero in the middle', input: [[2, 3, 0, 4]] }, { name: 'two negatives', input: [[-2, 3, -4]] }, { name: 'negative then zero', input: [[-2, 0, -1]] }],
    random: (r, n) => [Array.from({ length: Math.max(1, Math.min(25, n)) }, () => ri(r, -2, 2))], stressMax: 25,
  },
  {
    id: 'min-add-valid', title: 'Fewest parentheses to add', difficulty: 'Easy', skill: 'edge-case reasoning',
    statement: () => 'The text contains only ( and ). Return the smallest number of parentheses you must insert (anywhere) so that the text becomes balanced.',
    fn: 'minAddToValid', params: [{ name: 's', type: 'string' }], returns: 'number', compare: 'exact', uses: ['size', 'edgeCases', 'stress'],
    properties: ['compared exactly', 'unmatched closers and unmatched openers both count', 'the empty string needs 0'],
    starter: 'function minAddToValid(s: string): number {\n  // smallest number of parentheses to insert to balance s\n  return 0;\n}\n',
    ref: "function minAddToValid(s: string): number {\n  let open = 0;\n  let added = 0;\n  for (const ch of s) {\n    if (ch === '(') {\n      open++;\n    } else if (open > 0) {\n      open--;\n    } else {\n      added++;\n    }\n  }\n  return added + open;\n}\n",
    edges: () => [{ name: 'empty', input: [''] }, { name: 'one opener', input: ['('] }, { name: 'one closer', input: [')'] }, { name: 'balanced', input: ['()()'] }, { name: 'closer first', input: ['))(('] }, { name: 'all openers', input: ['((('] }],
    random: (r, n) => [Array.from({ length: n }, () => (r() < 0.5 ? '(' : ')')).join('')], stressMax: 100000,
  },
  {
    id: 'subarray-sum-k', title: 'Count stretches with a given sum', difficulty: 'Medium', skill: 'complexity analysis',
    statement: () => 'Given integers (possibly negative) and a number k, return how many contiguous, non-empty stretches of the list add up to exactly k.',
    fn: 'subarraySum', params: [{ name: 'nums', type: 'number[]' }, { name: 'k', type: 'number' }], returns: 'number', compare: 'exact', uses: ['size', 'range', 'distribution', 'edgeCases', 'stress'],
    properties: ['compared exactly', 'negative values rule out a simple sliding window', 'overlapping stretches are all counted'],
    starter: 'function subarraySum(nums: number[], k: number): number {\n  // number of contiguous stretches whose sum equals k\n  return 0;\n}\n',
    ref: 'function subarraySum(nums: number[], k: number): number {\n  const counts = new Map<number, number>();\n  counts.set(0, 1);\n  let sum = 0;\n  let total = 0;\n  for (const x of nums) {\n    sum += x;\n    total += counts.get(sum - k) ?? 0;\n    counts.set(sum, (counts.get(sum) ?? 0) + 1);\n  }\n  return total;\n}\n',
    edges: () => [{ name: 'empty', input: [[], 0] }, { name: 'single match', input: [[3], 3] }, { name: 'overlapping', input: [[1, 1, 1], 2] }, { name: 'zero-sum stretches', input: [[1, -1, 0], 0] }, { name: 'no match', input: [[1, 2], 7] }],
    random: (r, n, p) => { const a = genArray(r, n, { ...p, range: Math.min(p.range, 5) }); const k = a.length && r() < 0.8 ? a.slice(0, ri(r, 1, Math.min(3, a.length))).reduce((x, y) => x + y, 0) : ri(r, -5, 5); return [a, k]; }, stressMax: 30000,
  },
];

export const templateById = (id: string): Template => { const t = TEMPLATES.find((x) => x.id === id); if (!t) throw new RangeError(`Unknown template ${id}`); return t; };

const refCache = new Map<string, (...a: unknown[]) => unknown>();
export function refFn(t: Template): (...a: unknown[]) => unknown { let f = refCache.get(t.id); if (!f) { f = compileRef(t.ref, t.fn); refCache.set(t.id, f); } return f; }
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export interface Suite { tests: TestCase[]; names: string[]; spec: ProblemSpec }
export function specOf(t: Template): ProblemSpec { return { kind: 'function', fn: t.fn, params: t.params, returns: { type: t.returns }, compare: t.compare, checker: t.checker }; }

/** Deterministic: the same (template, seed, params) always yields the same tests. Expected values come from the reference. */
export function buildSuite(t: Template, seed: number, p: ChallengeParams): Suite {
  const r = rng(seed * 7919 + t.id.length); const cases: { name: string; input: unknown[] }[] = [];
  if (p.edgeCases) cases.push(...t.edges(p));
  for (let i = 0; i < 3; i++) cases.push({ name: `small ${i + 1}`, input: t.random(r, ri(r, 2, 6), p) });
  for (let i = 0; i < 3; i++) cases.push({ name: `medium ${i + 1} (size ${p.size})`, input: t.random(r, p.size, p) });
  if (p.stress) { const n = Math.min(t.stressMax, p.stressSize > 0 ? p.stressSize : Math.max(p.size * 20, 500)); cases.push({ name: `stress (size ${n})`, input: t.random(r, n, p) }); }
  const f = refFn(t);
  const tests = cases.map((c): TestCase => ({ name: c.name, input: clone(c.input), expected: f(...clone(c.input)) }));
  return { tests, names: cases.map((c) => c.name), spec: specOf(t) };
}

export function statementOf(t: Template, p: ChallengeParams): string { return t.statement(p); }

export interface MutantResult { code: string; mutation: Mutation; failing: number; total: number }

/**
 * Picks a bug for `seed`: candidates are tried in a seed-determined order and only a mutant that (a) still compiles and
 * (b) really fails at least one test in the sandbox is accepted. Subtle bugs (some tests still pass) are preferred.
 */
export async function pickMutant(t: Template, suite: Suite, seed: number, tries = 10): Promise<MutantResult | null> {
  const candidates = orderCandidates(mutationCandidates(t.ref), seed);
  let fallback: MutantResult | null = null; let n = 0;
  for (const m of candidates) {
    if (n >= tries) break;
    const code = applyMutation(t.ref, m); if (!parses(code)) continue; n++;
    const run = await runTests({ language: 'typescript' as Language, code, spec: suite.spec, tests: suite.tests, limits: { perTestMs: 600, totalMs: 6000 }, typeCheck: false });
    if (run.status === 'COMPILE_ERROR' || run.status === 'INTERNAL_ERROR') continue;
    const failing = run.results.filter((x) => x.status !== 'passed').length;
    if (failing === 0) continue; // equivalent mutant: not a bug
    const res = { code, mutation: m, failing, total: suite.tests.length };
    if (failing < suite.tests.length) return res; // subtle: some tests still pass
    fallback ??= res;
  }
  return fallback;
}

export async function runChallenge(t: Template, suite: Suite, code: string, language: Language, limits?: { perTestMs: number }): Promise<RunResult> {
  return runTests({ language, code, spec: suite.spec, tests: suite.tests, limits, typeCheck: true });
}
