// @ts-nocheck -- reference solutions are plain self-contained JS executed in the sandbox.
import { D, T, randInts, randStr, type Def } from './define.ts';

const big = randInts(11, 20000, 1000, 1e6); // all > 579, so no accidental extra pair for the large case

export const ARRAYS: Def[] = [
  {
    id: 1,
    summary: 'Given an array of integers and a target, return the indices of the two different elements that add up to the target. Exactly one valid pair exists.',
    hints: ['A brute force over all pairs is O(n²). What do you need to know about each number to find its partner?', 'Store each value you have seen with its index; look up target - current.'],
    constraints: ['2 ≤ nums.length ≤ 10⁴ (this suite also includes 2·10⁴)', 'Exactly one solution; the same element may not be used twice'],
    sig: 'twoSum(nums: number[], target: number): number[]', compare: 'unordered',
    cases: [
      T([[2, 7, 11, 15], 9], [0, 1], 'Example 1'), T([[3, 2, 4], 6], [1, 2], 'Example 2'), T([[3, 3], 6], [0, 1], 'Example 3'),
      T([[-1, -2, -3, -4, -5], -8], [2, 4], 'Negatives'), T([[0, 4, 3, 0], 0], [0, 3], 'Zeros'), T([[1, 5, 5, 8], 10], [1, 2], 'Duplicate values'),
      T([[...big.slice(0, 19998), 123, 456], 579], [19998, 19999], 'Large input (pair at the end)'),
    ],
    ref: function twoSum(nums, target) { const m = new Map(); for (let i = 0; i < nums.length; i++) { const j = m.get(target - nums[i]); if (j !== undefined) return [j, i]; m.set(nums[i], i); } return []; },
  },
  {
    id: 217,
    summary: 'Return true if any value appears at least twice in the array.',
    hints: ['Sorting makes duplicates adjacent.', 'A Set gives O(n) time.'],
    sig: 'containsDuplicate(nums: number[]): boolean',
    cases: [T([[1, 2, 3, 1]], true), T([[1, 2, 3, 4]], false), T([[1, 1, 1, 3, 3, 4, 3, 2, 4, 2]], true), T([[7]], false), T([[0, -0, 5]], true), T([randInts(5, 20000, 0, 1e9)], undefined, 'Large input')],
    ref: function containsDuplicate(nums) { return new Set(nums).size !== nums.length; },
  },
  {
    id: 242,
    summary: 'Decide whether the second string is a rearrangement of the letters of the first.',
    hints: ['Different lengths can never match.', 'Count characters: increment for s, decrement for t.'],
    sig: 'isAnagram(s: string, t: string): boolean',
    cases: [T(['anagram', 'nagaram'], true), T(['rat', 'car'], false), T(['a', 'a'], true), T(['ab', 'a'], false), T(['aacc', 'ccac'], false), T([randStr(1, 20000), randStr(1, 20000)], true, 'Large identical strings')],
    ref: function isAnagram(s, t) { if (s.length !== t.length) return false; const c = {}; for (const ch of s) c[ch] = (c[ch] || 0) + 1; for (const ch of t) { if (!c[ch]) return false; c[ch]--; } return true; },
  },
  {
    id: 49,
    summary: 'Group the strings so that each group contains words that are anagrams of each other. Groups and members may be returned in any order.',
    hints: ['Two words are anagrams exactly when their sorted letters (or letter counts) agree.', 'Use that canonical form as a hash-map key.'],
    sig: 'groupAnagrams(strs: string[]): string[][]', compare: 'unorderedDeep',
    cases: [T([['eat', 'tea', 'tan', 'ate', 'nat', 'bat']], [['bat'], ['nat', 'tan'], ['ate', 'eat', 'tea']]), T([['']], [['']]), T([['a']], [['a']]), T([['ab', 'ba', 'abc', 'cba', 'bca', 'c']], [['ab', 'ba'], ['abc', 'cba', 'bca'], ['c']]), T([['', '']], [['', '']])],
    ref: function groupAnagrams(strs) { const m = new Map(); for (const s of strs) { const k = [...s].sort().join(''); if (!m.has(k)) m.set(k, []); m.get(k).push(s); } return [...m.values()]; },
  },
  {
    id: 347,
    summary: 'Return the k most frequent values of the array (the answer is unique in these tests; any order).',
    hints: ['Count frequencies first.', 'Bucket values by frequency (index = count) for O(n), or use a heap of size k.'],
    sig: 'topKFrequent(nums: number[], k: number): number[]', compare: 'unordered',
    cases: [T([[1, 1, 1, 2, 2, 3], 2], [1, 2]), T([[1], 1], [1]), T([[4, 4, 4, 4, 5, 5, 5, 6, 6, 7], 3], [4, 5, 6]), T([[-1, -1, 2, 2, 2, 3], 1], [2]), T([[...Array(5000).fill(9), ...Array(3000).fill(8), ...Array(10).fill(1), 2, 3], 2], [9, 8])],
    ref: function topKFrequent(nums, k) { const c = new Map(); for (const n of nums) c.set(n, (c.get(n) || 0) + 1); return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map((e) => e[0]); },
  },
  {
    id: 238,
    summary: 'For each position, return the product of all the other elements, without using division, in O(n).',
    hints: ['The answer at i is (product of everything left of i) × (product of everything right of i).', 'Fill left products in one pass, then multiply right products in a second pass using one running variable.'],
    sig: 'productExceptSelf(nums: number[]): number[]',
    cases: [T([[1, 2, 3, 4]], [24, 12, 8, 6]), T([[-1, 1, 0, -3, 3]], [0, 0, 9, 0, 0]), T([[2, 3]], [3, 2]), T([[0, 0]], [0, 0]), T([[5, 0, 2]], [0, 10, 0]), T([[1, 1, 1, 1, 1, 1]], [1, 1, 1, 1, 1, 1]), T([randInts(8, 20000, -1, 1)], undefined, 'Large input')],
    ref: function productExceptSelf(nums) { const n = nums.length, r = new Array(n).fill(1); let p = 1; for (let i = 0; i < n; i++) { r[i] = p; p *= nums[i]; } p = 1; for (let i = n - 1; i >= 0; i--) { r[i] *= p; p *= nums[i]; } return r.map((x) => (x === 0 ? 0 : x)); },
  },
  {
    id: 36,
    summary: 'Check that a partially filled 9×9 Sudoku board has no repeated digit in any row, column or 3×3 box ("." is empty). It need not be solvable.',
    hints: ['Track seen digits per row, per column and per box.', 'Box index = floor(r/3)*3 + floor(c/3).'],
    sig: 'isValidSudoku(board: string[][]): boolean',
    cases: (() => {
      const valid = ['53..7....', '6..195...', '.98....6.', '8...6...3', '4..8.3..1', '7...2...6', '.6....28.', '...419..5', '....8..79'].map((r) => r.split(''));
      const dupBox = valid.map((r) => [...r]); dupBox[0][0] = '8';
      const dupCol = valid.map((r) => [...r]); dupCol[8][0] = '5';
      const dupRow = valid.map((r) => [...r]); dupRow[0][2] = '5';
      const empty = Array.from({ length: 9 }, () => Array(9).fill('.'));
      return [T([valid], true, 'Valid board'), T([dupBox], false, 'Duplicate in row/box'), T([dupCol], false, 'Duplicate in column'), T([dupRow], false, 'Duplicate in row'), T([empty], true, 'Empty board')];
    })(),
    ref: function isValidSudoku(board) { const seen = new Set(); for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) { const v = board[r][c]; if (v === '.') continue; const keys = [`r${r}${v}`, `c${c}${v}`, `b${Math.floor(r / 3)}${Math.floor(c / 3)}${v}`]; for (const k of keys) { if (seen.has(k)) return false; seen.add(k); } } return true; },
  },
  {
    id: 128,
    summary: 'Return the length of the longest run of consecutive integers (in value, not position) present in the array, in O(n).',
    hints: ['Put everything in a set.', 'Only start counting from numbers whose predecessor (x-1) is absent.'],
    sig: 'longestConsecutive(nums: number[]): number',
    cases: [T([[100, 4, 200, 1, 3, 2]], 4), T([[0, 3, 7, 2, 5, 8, 4, 6, 0, 1]], 9), T([[]], 0), T([[1, 0, 1, 2]], 3), T([[-5, -4, -3, 10]], 3), T([Array.from({ length: 20000 }, (_, i) => 49999 - i)], 20000, 'Large run')],
    ref: function longestConsecutive(nums) { const s = new Set(nums); let best = 0; for (const x of s) { if (s.has(x - 1)) continue; let y = x; while (s.has(y + 1)) y++; best = Math.max(best, y - x + 1); } return best; },
  },
  {
    id: 14,
    summary: 'Return the longest common prefix shared by all strings in the array ("" if none).',
    hints: ['Compare column by column, stopping at the first mismatch or the shortest word.'],
    sig: 'longestCommonPrefix(strs: string[]): string',
    cases: [T([['flower', 'flow', 'flight']], 'fl'), T([['dog', 'racecar', 'car']], ''), T([['a']], 'a'), T([['', 'b']], ''), T([['abc', 'abc', 'abcd']], 'abc'), T([['ab', 'a']], 'a')],
    ref: function longestCommonPrefix(strs) { let p = strs[0]; for (const s of strs) { while (!s.startsWith(p)) p = p.slice(0, -1); } return p; },
  },
  {
    id: 169,
    summary: 'A value appears more than ⌊n/2⌋ times in the array; return it.',
    hints: ['A frequency map works in O(n) space.', 'Boyer–Moore voting uses O(1) space: keep a candidate and a counter.'],
    sig: 'majorityElement(nums: number[]): number',
    cases: [T([[3, 2, 3]], 3), T([[2, 2, 1, 1, 1, 2, 2]], 2), T([[1]], 1), T([[6, 5, 5]], 5), T([[...Array(30001).fill(7), ...randInts(2, 30000, 0, 5)]], 7)],
    ref: function majorityElement(nums) { let c = 0, cand = 0; for (const x of nums) { if (c === 0) cand = x; c += x === cand ? 1 : -1; } return cand; },
  },
  {
    id: 121,
    summary: 'Given daily prices, find the maximum profit from one buy followed by a later sell (0 if no profit is possible).',
    hints: ['Track the minimum price so far.', 'At each day the best sale is price − minSoFar.'],
    sig: 'maxProfit(prices: number[]): number',
    cases: [T([[7, 1, 5, 3, 6, 4]], 5), T([[7, 6, 4, 3, 1]], 0), T([[1]], 0), T([[2, 4, 1]], 2), T([[3, 3, 3]], 0), T([randInts(4, 20000, 0, 10000)], undefined, 'Large input')],
    ref: function maxProfit(prices) { let min = Infinity, best = 0; for (const p of prices) { min = Math.min(min, p); best = Math.max(best, p - min); } return best; },
  },
  {
    id: 53,
    summary: 'Return the largest sum of any non-empty contiguous subarray.',
    hints: ['Kadane: at each element decide whether to extend the running subarray or restart here.'],
    sig: 'maxSubArray(nums: number[]): number',
    cases: [T([[-2, 1, -3, 4, -1, 2, 1, -5, 4]], 6), T([[1]], 1), T([[5, 4, -1, 7, 8]], 23), T([[-3, -2, -1]], -1), T([[0, 0, 0]], 0), T([randInts(6, 20000, -100, 100)], undefined, 'Large input')],
    ref: function maxSubArray(nums) { let cur = nums[0], best = nums[0]; for (let i = 1; i < nums.length; i++) { cur = Math.max(nums[i], cur + nums[i]); best = Math.max(best, cur); } return best; },
  },
  {
    id: 152,
    summary: 'Return the largest product of any non-empty contiguous subarray.',
    hints: ['A negative number can turn the smallest product into the largest.', 'Track both the running max and running min ending at each index.'],
    sig: 'maxProduct(nums: number[]): number',
    cases: [T([[2, 3, -2, 4]], 6), T([[-2, 0, -1]], 0), T([[-2]], -2), T([[-2, 3, -4]], 24), T([[0, 2]], 2), T([[2, -5, -2, -4, 3]], 24), T([[-1, -1, -1, -1]], 1)],
    ref: function maxProduct(nums) { let mx = nums[0], mn = nums[0], best = nums[0]; for (let i = 1; i < nums.length; i++) { const x = nums[i]; const a = mx * x, b = mn * x; mx = Math.max(x, a, b); mn = Math.min(x, a, b); best = Math.max(best, mx); } return best; },
  },
  {
    id: 560,
    summary: 'Count the contiguous subarrays whose elements sum to exactly k.',
    hints: ['Negative numbers rule out a sliding window.', 'With prefix sums, a subarray sums to k when prefix[j] − prefix[i] = k; count prior prefixes with a hash map.'],
    sig: 'subarraySum(nums: number[], k: number): number',
    cases: [T([[1, 1, 1], 2], 2), T([[1, 2, 3], 3], 2), T([[1, -1, 0], 0], 3), T([[0, 0, 0], 0], 6), T([[-1, -1, 1], 0], 1), T([randInts(3, 20000, -10, 10), 7], undefined, 'Large input')],
    ref: function subarraySum(nums, k) { const m = new Map([[0, 1]]); let s = 0, c = 0; for (const x of nums) { s += x; c += m.get(s - k) || 0; m.set(s, (m.get(s) || 0) + 1); } return c; },
  },
  {
    id: 88,
    summary: 'Merge sorted nums2 (length n) into sorted nums1 in place; nums1 has m real elements followed by n zero slots.',
    hints: ['Merging from the front overwrites unread values.', 'Fill nums1 from the back, taking the larger of the two tails each time.'],
    sig: 'merge(nums1: number[], m: number, nums2: number[], n: number): void', inplace: 0,
    cases: [T([[1, 2, 3, 0, 0, 0], 3, [2, 5, 6], 3], [1, 2, 2, 3, 5, 6]), T([[1], 1, [], 0], [1]), T([[0], 0, [1], 1], [1]), T([[4, 5, 6, 0, 0, 0], 3, [1, 2, 3], 3], [1, 2, 3, 4, 5, 6]), T([[2, 0], 1, [1], 1], [1, 2])],
    ref: function merge(nums1, m, nums2, n) { let i = m - 1, j = n - 1, k = m + n - 1; while (j >= 0) nums1[k--] = i >= 0 && nums1[i] > nums2[j] ? nums1[i--] : nums2[j--]; },
  },
  {
    id: 189,
    summary: 'Rotate the array to the right by k steps, in place.',
    hints: ['k may exceed the length; use k mod n.', 'Reverse everything, then reverse the first k and the last n−k.'],
    sig: 'rotate(nums: number[], k: number): void', inplace: 0,
    cases: [T([[1, 2, 3, 4, 5, 6, 7], 3], [5, 6, 7, 1, 2, 3, 4]), T([[-1, -100, 3, 99], 2], [3, 99, -1, -100]), T([[1], 5], [1]), T([[1, 2], 3], [2, 1]), T([[1, 2, 3], 3], [1, 2, 3]), T([randInts(9, 20000, 0, 99), 54321], undefined, 'Large input')],
    ref: function rotate(nums, k) { const n = nums.length; k %= n; const rev = (a, b) => { while (a < b) { [nums[a], nums[b]] = [nums[b], nums[a]]; a++; b--; } }; rev(0, n - 1); rev(0, k - 1); rev(k, n - 1); },
  },
  {
    id: 283,
    summary: 'Move all zeros to the end while keeping the relative order of the non-zero elements, in place.',
    hints: ['Keep a write index for the next non-zero value.'],
    sig: 'moveZeroes(nums: number[]): void', inplace: 0,
    cases: [T([[0, 1, 0, 3, 12]], [1, 3, 12, 0, 0]), T([[0]], [0]), T([[1, 2, 3]], [1, 2, 3]), T([[0, 0, 1]], [1, 0, 0]), T([[4, 0, 0, 5, 0, 6]], [4, 5, 6, 0, 0, 0])],
    ref: function moveZeroes(nums) { let w = 0; for (let i = 0; i < nums.length; i++) if (nums[i] !== 0) nums[w++] = nums[i]; while (w < nums.length) nums[w++] = 0; },
  },
  {
    id: 26,
    summary: 'Remove duplicates from a sorted array in place; return the new length k. Only the first k elements are checked.',
    hints: ['Because the array is sorted, a duplicate equals the previously kept value.'],
    sig: 'removeDuplicates(nums: number[]): number', inplace: 0, prefixOfReturn: true,
    cases: [T([[1, 1, 2]], [2, [1, 2]]), T([[0, 0, 1, 1, 1, 2, 2, 3, 3, 4]], [5, [0, 1, 2, 3, 4]]), T([[1]], [1, [1]]), T([[1, 2, 3]], [3, [1, 2, 3]]), T([[2, 2, 2, 2]], [1, [2]])],
    ref: function removeDuplicates(nums) { let w = 0; for (let i = 0; i < nums.length; i++) if (i === 0 || nums[i] !== nums[w - 1]) nums[w++] = nums[i]; return w; },
  },
  {
    id: 27,
    summary: 'Remove all occurrences of a value in place; return the new length k. The first k elements (any order) are checked.',
    hints: ['Copy non-matching values forward with a write index.'],
    sig: 'removeElement(nums: number[], val: number): number', inplace: 0, prefixOfReturn: true, compare: 'custom', checker: 'retPrefixUnordered',
    cases: [T([[3, 2, 2, 3], 3], [2, [2, 2]]), T([[0, 1, 2, 2, 3, 0, 4, 2], 2], [5, [0, 1, 3, 0, 4]]), T([[], 1], [0, []]), T([[4, 5], 4], [1, [5]]), T([[1, 1, 1], 1], [0, []])],
    ref: function removeElement(nums, val) { let w = 0; for (const x of nums) if (x !== val) nums[w++] = x; return w; },
  },
  {
    id: 380,
    summary: 'Design a set supporting insert, remove and getRandom (uniform over current elements), each in average O(1).',
    hints: ['An array gives O(1) random access; a hash map from value to index gives O(1) lookup.', 'To remove, swap the element with the last one, then pop.'],
    design: { cls: 'RandomizedSet', methods: ['insert(val: number): boolean', 'remove(val: number): boolean', 'getRandom(): number'] },
    cases: [
      D(['RandomizedSet', 'insert', 'remove', 'insert', 'remove', 'insert', 'getRandom'], [[], [1], [2], [2], [1], [2], []], [null, true, false, true, true, false, 2], 'Example (getRandom only on a single-element set)'),
      D(['RandomizedSet', 'insert', 'insert', 'insert', 'remove', 'remove', 'remove', 'getRandom'], [[], [5], [5], [6], [5], [5], [7], []], [null, true, false, true, true, false, false, 6]),
      D(['RandomizedSet', 'remove', 'insert', 'remove', 'insert', 'insert', 'remove', 'remove', 'getRandom'], [[], [0], [0], [0], [3], [4], [3], [0], []], [null, false, true, true, true, true, true, false, 4]),
    ],
    ref: class RandomizedSet { constructor() { this.a = []; this.m = new Map(); } insert(v) { if (this.m.has(v)) return false; this.m.set(v, this.a.length); this.a.push(v); return true; } remove(v) { if (!this.m.has(v)) return false; const i = this.m.get(v), last = this.a[this.a.length - 1]; this.a[i] = last; this.m.set(last, i); this.a.pop(); this.m.delete(v); return true; } getRandom() { return this.a[Math.floor(Math.random() * this.a.length)]; } },
  },
];
