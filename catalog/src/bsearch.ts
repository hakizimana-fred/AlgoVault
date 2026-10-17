// @ts-nocheck
import { D, T, randInts, type Def } from './define.ts';

const asc = (seed, n, lo, hi) => [...new Set(randInts(seed, n, lo, hi))].sort((a, b) => a - b);
const bigSorted = asc(3, 30000, -1e6, 1e6);

export const BSEARCH: Def[] = [
  {
    id: 704, summary: 'Return the index of target in a sorted array of distinct integers, or -1. Must run in O(log n).', hints: ['Halve the search range each step.'],
    sig: 'search(nums: number[], target: number): number',
    cases: [T([[-1, 0, 3, 5, 9, 12], 9], 4), T([[-1, 0, 3, 5, 9, 12], 2], -1), T([[5], 5], 0), T([[5], -5], -1), T([[1, 3], 3], 1), T([bigSorted, bigSorted[12345]], 12345, 'Large input')],
    ref: function search(a, t) { let l = 0, h = a.length - 1; while (l <= h) { const m = (l + h) >> 1; if (a[m] === t) return m; if (a[m] < t) l = m + 1; else h = m - 1; } return -1; },
  },
  {
    id: 74, summary: 'A matrix has sorted rows and each row starts after the previous row ends. Decide whether target is present, in O(log(m·n)).', hints: ['Treat the matrix as one sorted array of m·n items; map index → (index / n, index % n).'],
    sig: 'searchMatrix(matrix: number[][], target: number): boolean',
    cases: [T([[[1, 3, 5, 7], [10, 11, 16, 20], [23, 30, 34, 60]], 3], true), T([[[1, 3, 5, 7], [10, 11, 16, 20], [23, 30, 34, 60]], 13], false), T([[[1]], 1], true), T([[[1]], 0], false), T([[[1], [3]], 3], true), T([[[1, 3]], 2], false)],
    ref: function searchMatrix(m, t) { const n = m[0].length; let l = 0, h = m.length * n - 1; while (l <= h) { const mid = (l + h) >> 1, v = m[Math.floor(mid / n)][mid % n]; if (v === t) return true; if (v < t) l = mid + 1; else h = mid - 1; } return false; },
  },
  {
    id: 875, summary: 'Piles of bananas must be eaten within h hours; each hour pick one pile and eat up to k from it. Return the minimum integer k that finishes in time.', hints: ['Binary search k between 1 and the biggest pile; feasibility is monotonic.'],
    sig: 'minEatingSpeed(piles: number[], h: number): number',
    cases: [T([[3, 6, 7, 11], 8], 4), T([[30, 11, 23, 4, 20], 5], 30), T([[30, 11, 23, 4, 20], 6], 23), T([[1], 1], 1), T([[1000000000], 2], 500000000), T([randInts(4, 20000, 1, 1e9), 40000], undefined, 'Large input')],
    ref: function minEatingSpeed(p, h) { let l = 1, r = Math.max(...p); while (l < r) { const m = (l + r) >> 1; let t = 0; for (const x of p) t += Math.ceil(x / m); if (t <= h) r = m; else l = m + 1; } return l; },
  },
  {
    id: 153, summary: 'A sorted array of unique values was rotated at an unknown pivot; return its minimum in O(log n).', hints: ['Compare mid with the right end to decide which half holds the pivot.'],
    sig: 'findMin(nums: number[]): number',
    cases: [T([[3, 4, 5, 1, 2]], 1), T([[4, 5, 6, 7, 0, 1, 2]], 0), T([[11, 13, 15, 17]], 11), T([[2, 1]], 1), T([[1]], 1), T([[...bigSorted.slice(7000), ...bigSorted.slice(0, 7000)]], bigSorted[0], 'Large input')],
    ref: function findMin(a) { let l = 0, r = a.length - 1; while (l < r) { const m = (l + r) >> 1; if (a[m] > a[r]) l = m + 1; else r = m; } return a[l]; },
  },
  {
    id: 33, summary: 'Search for target in a rotated sorted array of distinct values; return its index or -1, in O(log n).', hints: ['At every step one half is sorted; decide whether the target lies inside it.'],
    sig: 'search(nums: number[], target: number): number',
    cases: [T([[4, 5, 6, 7, 0, 1, 2], 0], 4), T([[4, 5, 6, 7, 0, 1, 2], 3], -1), T([[1], 0], -1), T([[1], 1], 0), T([[3, 1], 1], 1), T([[5, 1, 3], 5], 0), T([[...bigSorted.slice(9000), ...bigSorted.slice(0, 9000)], bigSorted[100]], 21100 - 0 + 0 === 0 ? 0 : undefined, 'Large input')],
    ref: function search(a, t) { let l = 0, r = a.length - 1; while (l <= r) { const m = (l + r) >> 1; if (a[m] === t) return m; if (a[l] <= a[m]) { if (a[l] <= t && t < a[m]) r = m - 1; else l = m + 1; } else { if (a[m] < t && t <= a[r]) l = m + 1; else r = m - 1; } } return -1; },
  },
  {
    id: 981, summary: 'Design a key-value store where set(key, value, timestamp) records values and get(key, timestamp) returns the value with the largest timestamp ≤ the query (or ""). Timestamps per key increase.', hints: ['Keep, per key, an array of (timestamp, value); binary search it on get.'],
    design: { cls: 'TimeMap', methods: ['set(key: string, value: string, timestamp: number): void', 'get(key: string, timestamp: number): string'] },
    cases: [D(['TimeMap', 'set', 'get', 'get', 'set', 'get', 'get'], [[], ['foo', 'bar', 1], ['foo', 1], ['foo', 3], ['foo', 'bar2', 4], ['foo', 4], ['foo', 5]], [null, null, 'bar', 'bar', null, 'bar2', 'bar2']),
      D(['TimeMap', 'get', 'set', 'get', 'get'], [[], ['x', 5], ['x', 'a', 10], ['x', 9], ['y', 10]], [null, '', null, '', '']),
      D(['TimeMap', 'set', 'set', 'set', 'get', 'get', 'get'], [[], ['k', 'v1', 1], ['k', 'v2', 5], ['k', 'v3', 9], ['k', 6], ['k', 100], ['k', 1]], [null, null, null, null, 'v2', 'v3', 'v1'])],
    ref: class TimeMap { constructor() { this.m = new Map(); } set(k, v, t) { if (!this.m.has(k)) this.m.set(k, []); this.m.get(k).push([t, v]); } get(k, t) { const a = this.m.get(k); if (!a) return ''; let l = 0, h = a.length - 1, r = ''; while (l <= h) { const m = (l + h) >> 1; if (a[m][0] <= t) { r = a[m][1]; l = m + 1; } else h = m - 1; } return r; } },
  },
  {
    id: 4, summary: 'Return the median of the combined values of two sorted arrays in O(log(min(m, n))).', hints: ['Binary search the partition of the shorter array so that all left elements ≤ all right elements.'],
    sig: 'findMedianSortedArrays(nums1: number[], nums2: number[]): number', compare: 'float', epsilon: 1e-5,
    cases: [T([[1, 3], [2]], 2), T([[1, 2], [3, 4]], 2.5), T([[], [1]], 1), T([[0, 0], [0, 0]], 0), T([[2], []], 2), T([[1, 2, 3, 4, 5], [6, 7, 8]], 4.5), T([bigSorted.slice(0, 15000), bigSorted.slice(15000)], undefined, 'Large input')],
    ref: function findMedianSortedArrays(a, b) { const m = [...a, ...b].sort((x, y) => x - y), n = m.length; return n % 2 ? m[(n - 1) / 2] : (m[n / 2 - 1] + m[n / 2]) / 2; },
  },
  {
    id: 35, summary: 'Return the index where target is found in a sorted array, or where it would be inserted to keep the order.', hints: ['Lower-bound binary search.'],
    sig: 'searchInsert(nums: number[], target: number): number',
    cases: [T([[1, 3, 5, 6], 5], 2), T([[1, 3, 5, 6], 2], 1), T([[1, 3, 5, 6], 7], 4), T([[1, 3, 5, 6], 0], 0), T([[1], 1], 0), T([[1], 2], 1)],
    ref: function searchInsert(a, t) { let l = 0, h = a.length; while (l < h) { const m = (l + h) >> 1; if (a[m] < t) l = m + 1; else h = m; } return l; },
  },
  {
    id: 278, summary: 'Versions 1..n; from some version `bad` onward every version is bad. Find the first bad version with few calls. (In AlgoVault the isBadVersion API is passed as a second argument; the test data holds the secret.)', hints: ['Binary search for the first version where isBadVersion is true.'],
    sig: 'firstBadVersion(n: number, isBadVersion: (version: number) => boolean): number', inAdapters: [undefined, 'badVersion'],
    cases: [T([5, 4], 4), T([1, 1], 1), T([2, 1], 1), T([2, 2], 2), T([2126753390, 1702766719], 1702766719, 'Huge n (needs O(log n) calls and no overflow)')],
    ref: function firstBadVersion(n, isBad) { let l = 1, r = n; while (l < r) { const m = l + Math.floor((r - l) / 2); if (isBad(m)) r = m; else l = m + 1; } return l; },
  },
  {
    id: 34, summary: 'Return the first and last index of target in a sorted array ([-1, -1] if absent), in O(log n).', hints: ['Run lower-bound twice: for target and for target + 1.'],
    sig: 'searchRange(nums: number[], target: number): number[]',
    cases: [T([[5, 7, 7, 8, 8, 10], 8], [3, 4]), T([[5, 7, 7, 8, 8, 10], 6], [-1, -1]), T([[], 0], [-1, -1]), T([[1], 1], [0, 0]), T([[2, 2, 2, 2], 2], [0, 3]), T([[1, 2, 3], 3], [2, 2])],
    ref: function searchRange(a, t) { const lb = (x) => { let l = 0, h = a.length; while (l < h) { const m = (l + h) >> 1; if (a[m] < x) l = m + 1; else h = m; } return l; }; const s = lb(t); return s < a.length && a[s] === t ? [s, lb(t + 1) - 1] : [-1, -1]; },
  },
  {
    id: 69, summary: 'Return the integer square root (rounded down) of a non-negative integer without using a built-in power function.', hints: ['Binary search the largest k with k·k ≤ x.'],
    sig: 'mySqrt(x: number): number',
    cases: [T([4], 2), T([8], 2), T([0], 0), T([1], 1), T([2147395600], 46340), T([2147483647], 46340), T([99999999], 9999)],
    ref: function mySqrt(x) { let l = 0, r = 46341; while (l < r) { const m = (l + r + 1) >> 1; if (m * m <= x) l = m; else r = m - 1; } return l; },
  },
  {
    id: 540, summary: 'In a sorted array where every value appears twice except one, find the single value in O(log n).', hints: ['Pairs start at even indices before the lone element and at odd indices after it.'],
    sig: 'singleNonDuplicate(nums: number[]): number',
    cases: [T([[1, 1, 2, 3, 3, 4, 4, 8, 8]], 2), T([[3, 3, 7, 7, 10, 11, 11]], 10), T([[5]], 5), T([[1, 2, 2]], 1), T([[1, 1, 2]], 2), T([Array.from({ length: 20000 }, (_, i) => Math.floor(i / 2) * 2 + 1 - (i < 10001 ? 0 : 0)).slice(0, 10000).flatMap((v) => [v, v]).slice(0, 10000).concat([999999]).concat(Array.from({ length: 5000 }, (_, i) => 1000000 + i).flatMap((v) => [v, v]))], 999999, 'Large input')],
    ref: function singleNonDuplicate(a) { let l = 0, r = a.length - 1; while (l < r) { let m = (l + r) >> 1; if (m % 2) m--; if (a[m] === a[m + 1]) l = m + 2; else r = m; } return a[l]; },
  },
];
