// @ts-nocheck -- reference solutions are plain self-contained JS executed in the sandbox.
import { T, randInts, randStr, type Def } from './define.ts';

const sortedBig = randInts(21, 20000, -100000, 100000).sort((a, b) => a - b);

export const POINTERS: Def[] = [
  {
    id: 125, summary: 'After lowercasing and discarding every non-alphanumeric character, decide whether the string reads the same forwards and backwards.',
    hints: ['Two pointers moving inward; skip characters that are not letters or digits.'], sig: 'isPalindrome(s: string): boolean',
    cases: [T(['A man, a plan, a canal: Panama'], true), T(['race a car'], false), T([' '], true), T(['0P'], false), T(['.,'], true), T(['ab_a'], true), T([randStr(3, 10000) + ' ' + randStr(4, 10000).split('').reverse().join('')], false)],
    ref: function isPalindrome(s) { const t = s.toLowerCase().replace(/[^a-z0-9]/g, ''); let i = 0, j = t.length - 1; while (i < j) if (t[i++] !== t[j--]) return false; return true; },
  },
  {
    id: 167, summary: 'In a sorted array, find the two numbers that add to the target and return their 1-based indices [i, j] with i < j. Use only O(1) extra space.',
    hints: ['Sorted order lets you move one of two pointers inward depending on whether the sum is too small or too big.'], sig: 'twoSum(numbers: number[], target: number): number[]',
    cases: [T([[2, 7, 11, 15], 9], [1, 2]), T([[2, 3, 4], 6], [1, 3]), T([[-1, 0], -1], [1, 2]), T([[1, 2, 3, 4, 4, 9, 56, 90], 8], [4, 5]), T([[-10, -3, 0, 5, 9], -3 + 9 - 0], [2, 5]), T([[...sortedBig.map((x) => x + 300000), 1000001, 1000002], 2000003], [20001, 20002], 'Large input')],
    ref: function twoSum(a, t) { let i = 0, j = a.length - 1; while (i < j) { const s = a[i] + a[j]; if (s === t) return [i + 1, j + 1]; if (s < t) i++; else j--; } return []; },
  },
  {
    id: 15, summary: 'Return all unique triplets of numbers from the array that sum to zero. Order of triplets and of numbers within a triplet does not matter.',
    hints: ['Sort first. Fix one number and run two pointers on the rest.', 'Skip equal neighbours to avoid duplicate triplets.'], sig: 'threeSum(nums: number[]): number[][]', compare: 'unorderedDeep',
    cases: [T([[-1, 0, 1, 2, -1, -4]], [[-1, -1, 2], [-1, 0, 1]]), T([[0, 1, 1]], []), T([[0, 0, 0]], [[0, 0, 0]]), T([[0, 0, 0, 0]], [[0, 0, 0]]), T([[-2, 0, 1, 1, 2]], [[-2, 0, 2], [-2, 1, 1]]), T([[3, -2, 1, 0, -1, 2, -3]], undefined), T([randInts(31, 150, -100, 100)], undefined, 'Medium input')],
    ref: function threeSum(nums) { nums = [...nums].sort((a, b) => a - b); const r = []; for (let i = 0; i < nums.length - 2; i++) { if (i && nums[i] === nums[i - 1]) continue; let l = i + 1, h = nums.length - 1; while (l < h) { const s = nums[i] + nums[l] + nums[h]; if (s < 0) l++; else if (s > 0) h--; else { r.push([nums[i], nums[l], nums[h]]); l++; h--; while (l < h && nums[l] === nums[l - 1]) l++; } } } return r; },
  },
  {
    id: 11, summary: 'Given vertical lines of various heights, pick two that, together with the x-axis, hold the most water; return that area.',
    hints: ['Start with the widest pair; only moving the shorter line can possibly help.'], sig: 'maxArea(height: number[]): number',
    cases: [T([[1, 8, 6, 2, 5, 4, 8, 3, 7]], 49), T([[1, 1]], 1), T([[4, 3, 2, 1, 4]], 16), T([[1, 2, 1]], 2), T([[2, 3, 4, 5, 18, 17, 6]], 17), T([randInts(41, 20000, 0, 10000)], undefined, 'Large input')],
    ref: function maxArea(h) { let i = 0, j = h.length - 1, best = 0; while (i < j) { best = Math.max(best, Math.min(h[i], h[j]) * (j - i)); if (h[i] < h[j]) i++; else j--; } return best; },
  },
  {
    id: 42, summary: 'Given an elevation map as bar heights (width 1), compute how much rain water is trapped between the bars.',
    hints: ['Water above a bar = min(max height to its left, max to its right) − its height.', 'Two pointers with running left/right maxima avoid extra arrays.'], sig: 'trap(height: number[]): number',
    cases: [T([[0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1]], 6), T([[4, 2, 0, 3, 2, 5]], 9), T([[]], 0), T([[3]], 0), T([[1, 2, 3, 4]], 0), T([[5, 4, 3, 2, 1, 2, 3, 4, 5]], 16), T([randInts(51, 20000, 0, 1000)], undefined, 'Large input')],
    ref: function trap(h) { let l = 0, r = h.length - 1, lm = 0, rm = 0, w = 0; while (l < r) { if (h[l] < h[r]) { lm = Math.max(lm, h[l]); w += lm - h[l++]; } else { rm = Math.max(rm, h[r]); w += rm - h[r--]; } } return w; },
  },
  {
    id: 344, summary: 'Reverse an array of characters in place using O(1) extra memory.', hints: ['Swap the two ends and move inward.'],
    sig: 'reverseString(s: string[]): void', inplace: 0,
    cases: [T([['h', 'e', 'l', 'l', 'o']], ['o', 'l', 'l', 'e', 'h']), T([['H', 'a', 'n', 'n', 'a', 'h']], ['h', 'a', 'n', 'n', 'a', 'H']), T([['a']], ['a']), T([[]], []), T([randStr(61, 20000).split('')], undefined, 'Large input')],
    ref: function reverseString(s) { for (let i = 0, j = s.length - 1; i < j; i++, j--) [s[i], s[j]] = [s[j], s[i]]; },
  },
  {
    id: 977, summary: 'Given a sorted array (possibly with negatives), return the squares of its elements in sorted order, in O(n).',
    hints: ['The largest square is at one of the two ends. Fill the result from the back.'], sig: 'sortedSquares(nums: number[]): number[]',
    cases: [T([[-4, -1, 0, 3, 10]], [0, 1, 9, 16, 100]), T([[-7, -3, 2, 3, 11]], [4, 9, 9, 49, 121]), T([[5]], [25]), T([[-5, -4, -3]], [9, 16, 25]), T([[0, 0, 1]], [0, 0, 1]), T([sortedBig], undefined, 'Large input')],
    ref: function sortedSquares(a) { const r = new Array(a.length); let i = 0, j = a.length - 1; for (let k = a.length - 1; k >= 0; k--) { if (Math.abs(a[i]) > Math.abs(a[j])) r[k] = a[i] * a[i++]; else r[k] = a[j] * a[j--]; } return r; },
  },
  {
    id: 18, summary: 'Return all unique quadruplets of numbers (distinct positions) that sum to the target. Order does not matter.',
    hints: ['Sort, fix two numbers, two-pointer the rest, skip duplicates at every level.'], sig: 'fourSum(nums: number[], target: number): number[][]', compare: 'unorderedDeep',
    cases: [T([[1, 0, -1, 0, -2, 2], 0], [[-2, -1, 1, 2], [-2, 0, 0, 2], [-1, 0, 0, 1]]), T([[2, 2, 2, 2, 2], 8], [[2, 2, 2, 2]]), T([[0, 0, 0, 0], 1], []), T([[1000000000, 1000000000, 1000000000, 1000000000], -294967296], []), T([[-3, -1, 0, 2, 4, 5], 2], undefined), T([randInts(71, 200, -50, 50), 10], undefined, 'Medium input')],
    ref: function fourSum(nums, target) { nums = [...nums].sort((a, b) => a - b); const n = nums.length, r = []; for (let i = 0; i < n - 3; i++) { if (i && nums[i] === nums[i - 1]) continue; for (let j = i + 1; j < n - 2; j++) { if (j > i + 1 && nums[j] === nums[j - 1]) continue; let l = j + 1, h = n - 1; while (l < h) { const s = nums[i] + nums[j] + nums[l] + nums[h]; if (s < target) l++; else if (s > target) h--; else { r.push([nums[i], nums[j], nums[l], nums[h]]); l++; h--; while (l < h && nums[l] === nums[l - 1]) l++; } } } } return r; },
  },
  {
    id: 16, summary: 'Return the sum of three numbers from the array that is closest to the target (a unique closest sum exists in these tests).',
    hints: ['Same skeleton as 3Sum: sort, fix one, two pointers; track the best distance.'], sig: 'threeSumClosest(nums: number[], target: number): number',
    cases: [T([[-1, 2, 1, -4], 1], 2), T([[0, 0, 0], 1], 0), T([[1, 1, 1, 0], -100], 2), T([[4, 0, 5, -5, 3, 3, 0, -4, -5], -2], -2), T([[10, 20, 30, 40], 55], 60), T([[-100, -98, -2, -1], -101], -101)],
    ref: function threeSumClosest(nums, t) { nums = [...nums].sort((a, b) => a - b); let best = nums[0] + nums[1] + nums[2]; for (let i = 0; i < nums.length - 2; i++) { let l = i + 1, h = nums.length - 1; while (l < h) { const s = nums[i] + nums[l] + nums[h]; if (Math.abs(s - t) < Math.abs(best - t)) best = s; if (s < t) l++; else if (s > t) h--; else return s; } } return best; },
  },
  {
    id: 75, summary: 'Sort an array containing only 0, 1 and 2 in place, in a single pass, without a library sort.', hints: ['Dutch national flag: keep boundaries for 0s on the left and 2s on the right.'],
    sig: 'sortColors(nums: number[]): void', inplace: 0,
    cases: [T([[2, 0, 2, 1, 1, 0]], [0, 0, 1, 1, 2, 2]), T([[2, 0, 1]], [0, 1, 2]), T([[0]], [0]), T([[1, 1, 1]], [1, 1, 1]), T([[2, 2, 0, 0]], [0, 0, 2, 2]), T([randInts(81, 20000, 0, 2)], undefined, 'Large input')],
    ref: function sortColors(a) { let lo = 0, mid = 0, hi = a.length - 1; while (mid <= hi) { if (a[mid] === 0) { [a[lo], a[mid]] = [a[mid], a[lo]]; lo++; mid++; } else if (a[mid] === 2) { [a[mid], a[hi]] = [a[hi], a[mid]]; hi--; } else mid++; } },
  },
  {
    id: 151, summary: 'Reverse the order of the words in a string. Words are separated by one or more spaces; trim leading/trailing spaces and use single spaces in the result.',
    hints: ['Split on whitespace runs, reverse, join with one space.'], sig: 'reverseWords(s: string): string',
    cases: [T(['the sky is blue'], 'blue is sky the'), T(['  hello world  '], 'world hello'), T(['a good   example'], 'example good a'), T(['x'], 'x'), T(['   a   '], 'a')],
    ref: function reverseWords(s) { return s.trim().split(/\s+/).reverse().join(' '); },
  },
  {
    id: 392, summary: 'Decide whether the first string is a subsequence of the second (characters in order, not necessarily adjacent).', hints: ['Walk through t once, advancing a pointer in s on every match.'],
    sig: 'isSubsequence(s: string, t: string): boolean',
    cases: [T(['abc', 'ahbgdc'], true), T(['axc', 'ahbgdc'], false), T(['', 'abc'], true), T(['a', ''], false), T(['aaaa', 'aaa'], false), T(['abc', randStr(91, 20000) + 'abc'], true, 'Large input')],
    ref: function isSubsequence(s, t) { let i = 0; for (let j = 0; j < t.length && i < s.length; j++) if (s[i] === t[j]) i++; return i === s.length; },
  },
];
