// @ts-nocheck
import { T, randInts, randStr, type Def } from './define.ts';

export const SLIDING: Def[] = [
  {
    id: 3, summary: 'Return the length of the longest substring that contains no repeated character.', hints: ['Keep a window [l, r]; when s[r] was already seen inside the window, move l past its previous position.'],
    sig: 'lengthOfLongestSubstring(s: string): number',
    cases: [T(['abcabcbb'], 3), T(['bbbbb'], 1), T(['pwwkew'], 3), T([''], 0), T([' '], 1), T(['dvdf'], 3), T(['abba'], 2), T([randStr(1, 20000, 'abcdefghijklmnopqrstuvwxyz0123456789 !')], undefined, 'Large input')],
    ref: function lengthOfLongestSubstring(s) { const m = new Map(); let l = 0, best = 0; for (let r = 0; r < s.length; r++) { if (m.has(s[r]) && m.get(s[r]) >= l) l = m.get(s[r]) + 1; m.set(s[r], r); best = Math.max(best, r - l + 1); } return best; },
  },
  {
    id: 424, summary: 'You may change at most k characters of an uppercase string to any letter. Return the length of the longest run of one repeated letter you can obtain.', hints: ['A window is valid when its length minus the count of its most frequent letter is ≤ k.'],
    sig: 'characterReplacement(s: string, k: number): number',
    cases: [T(['ABAB', 2], 4), T(['AABABBA', 1], 4), T(['A', 0], 1), T(['ABCDE', 0], 1), T(['AAAA', 2], 4), T(['ABBB', 2], 4), T([randStr(2, 20000, 'ABC'), 50], undefined, 'Large input')],
    ref: function characterReplacement(s, k) { const c = {}; let l = 0, mx = 0, best = 0; for (let r = 0; r < s.length; r++) { c[s[r]] = (c[s[r]] || 0) + 1; mx = Math.max(mx, c[s[r]]); while (r - l + 1 - mx > k) { c[s[l]]--; l++; } best = Math.max(best, r - l + 1); } return best; },
  },
  {
    id: 567, summary: 'Return true if the second string contains a contiguous substring that is a permutation of the first string.', hints: ['Slide a fixed window of length |s1| over s2, maintaining letter counts.'],
    sig: 'checkInclusion(s1: string, s2: string): boolean',
    cases: [T(['ab', 'eidbaooo'], true), T(['ab', 'eidboaoo'], false), T(['a', 'a'], true), T(['abc', 'ab'], false), T(['adc', 'dcda'], true), T(['hello', 'ooolleoooleh'], false), T(['abcd', randStr(3, 20000, 'xyz')], false, 'Large input')],
    ref: function checkInclusion(a, b) { if (a.length > b.length) return false; const need = new Array(26).fill(0), win = new Array(26).fill(0); const k = (ch) => ch.charCodeAt(0) - 97; for (const ch of a) need[k(ch)]++; for (let i = 0; i < b.length; i++) { win[k(b[i])]++; if (i >= a.length) win[k(b[i - a.length])]--; if (i >= a.length - 1 && need.every((v, j) => v === win[j])) return true; } return false; },
  },
  {
    id: 76, summary: 'Return the shortest substring of s that contains every character of t (with multiplicity), or "" if none. A unique shortest window exists in these tests.', hints: ['Expand r until the window covers t, then shrink l while it still does; track the best.'],
    sig: 'minWindow(s: string, t: string): string',
    cases: [T(['ADOBECODEBANC', 'ABC'], 'BANC'), T(['a', 'a'], 'a'), T(['a', 'aa'], ''), T(['ab', 'b'], 'b'), T(['aaflslflsldkalskaaa', 'aaa'], 'aaa'), T(['xyz', 'abc'], ''), T(['cabwefgewcwaefgcf', 'cae'], 'cwae')],
    ref: function minWindow(s, t) { const need = {}; for (const c of t) need[c] = (need[c] || 0) + 1; let missing = t.length, l = 0, bs = 0, be = Infinity; for (let r = 0; r < s.length; r++) { if (need[s[r]] > 0) missing--; need[s[r]] = (need[s[r]] || 0) - 1; while (missing === 0) { if (r - l + 1 < be - bs) { bs = l; be = r + 1; } need[s[l]]++; if (need[s[l]] > 0) missing++; l++; } } return be === Infinity ? '' : s.slice(bs, be); },
  },
  {
    id: 239, summary: 'For every window of size k sliding across the array, output the maximum value in the window.', hints: ['Keep a deque of indices whose values are decreasing; the front is always the window maximum.'],
    sig: 'maxSlidingWindow(nums: number[], k: number): number[]',
    cases: [T([[1, 3, -1, -3, 5, 3, 6, 7], 3], [3, 3, 5, 5, 6, 7]), T([[1], 1], [1]), T([[1, -1], 1], [1, -1]), T([[9, 11], 2], [11]), T([[4, 3, 2, 1], 2], [4, 3, 2]), T([randInts(5, 20000, -10000, 10000), 500], undefined, 'Large input')],
    ref: function maxSlidingWindow(a, k) { const dq = [], r = []; let h = 0; for (let i = 0; i < a.length; i++) { while (dq.length > h && a[dq[dq.length - 1]] <= a[i]) dq.pop(); dq.push(i); if (dq[h] <= i - k) h++; if (i >= k - 1) r.push(a[dq[h]]); } return r; },
  },
  {
    id: 438, summary: 'Return the start indices of all substrings of s that are anagrams of p.', hints: ['Fixed-size window with letter counts; record the start when counts match.'],
    sig: 'findAnagrams(s: string, p: string): number[]', compare: 'unordered',
    cases: [T(['cbaebabacd', 'abc'], [0, 6]), T(['abab', 'ab'], [0, 1, 2]), T(['a', 'ab'], []), T(['aaaaaaaaaa', 'aaa'], [0, 1, 2, 3, 4, 5, 6, 7]), T([randStr(6, 20000, 'abc'), 'abcab'], undefined, 'Large input')],
    ref: function findAnagrams(s, p) { const r = [], need = new Array(26).fill(0), win = new Array(26).fill(0); const k = (c) => c.charCodeAt(0) - 97; for (const c of p) need[k(c)]++; for (let i = 0; i < s.length; i++) { win[k(s[i])]++; if (i >= p.length) win[k(s[i - p.length])]--; if (i >= p.length - 1 && need.every((v, j) => v === win[j])) r.push(i - p.length + 1); } return r; },
  },
  {
    id: 209, summary: 'Return the minimal length of a contiguous subarray of positive integers whose sum is at least target (0 if none).', hints: ['All numbers are positive, so a variable window works: grow right, shrink left while the sum still suffices.'],
    sig: 'minSubArrayLen(target: number, nums: number[]): number',
    cases: [T([7, [2, 3, 1, 2, 4, 3]], 2), T([4, [1, 4, 4]], 1), T([11, [1, 1, 1, 1, 1, 1, 1, 1]], 0), T([15, [1, 2, 3, 4, 5]], 5), T([5, [5]], 1), T([100000, randInts(7, 20000, 1, 100)], undefined, 'Large input')],
    ref: function minSubArrayLen(t, a) { let l = 0, s = 0, best = Infinity; for (let r = 0; r < a.length; r++) { s += a[r]; while (s >= t) { best = Math.min(best, r - l + 1); s -= a[l++]; } } return best === Infinity ? 0 : best; },
  },
  {
    id: 643, summary: 'Return the maximum average of any contiguous subarray of length k (answers within 1e-5 are accepted).', hints: ['Maintain the running sum of a fixed window.'],
    sig: 'findMaxAverage(nums: number[], k: number): number', compare: 'float', epsilon: 1e-5,
    cases: [T([[1, 12, -5, -6, 50, 3], 4], 12.75), T([[5], 1], 5), T([[0, 4, 0, 3, 2], 1], 4), T([[-1, -2, -3], 2], -1.5), T([randInts(8, 20000, -10000, 10000), 1000], undefined, 'Large input')],
    ref: function findMaxAverage(a, k) { let s = 0; for (let i = 0; i < k; i++) s += a[i]; let best = s; for (let i = k; i < a.length; i++) { s += a[i] - a[i - k]; best = Math.max(best, s); } return best / k; },
  },
  {
    id: 1456, summary: 'Return the maximum number of vowels (a, e, i, o, u) in any substring of length k.', hints: ['Fixed window; add the entering character, remove the leaving one.'],
    sig: 'maxVowels(s: string, k: number): number',
    cases: [T(['abciiidef', 3], 3), T(['aeiou', 2], 2), T(['leetcode', 3], 2), T(['rhythms', 4], 0), T(['weallloveyou', 7], 4), T([randStr(9, 20000), 777], undefined, 'Large input')],
    ref: function maxVowels(s, k) { const v = (c) => 'aeiou'.includes(c) ? 1 : 0; let c = 0; for (let i = 0; i < k; i++) c += v(s[i]); let best = c; for (let i = k; i < s.length; i++) { c += v(s[i]) - v(s[i - k]); best = Math.max(best, c); } return best; },
  },
  {
    id: 1004, summary: 'In a binary array you may flip at most k zeros to ones. Return the length of the longest run of ones you can get.', hints: ['Longest window containing at most k zeros.'],
    sig: 'longestOnes(nums: number[], k: number): number',
    cases: [T([[1, 1, 1, 0, 0, 0, 1, 1, 1, 1, 0], 2], 6), T([[0, 0, 1, 1, 0, 0, 1, 1, 1, 0, 1, 1, 0, 0, 0, 1, 1, 1, 1], 3], 10), T([[0], 0], 0), T([[1, 1], 0], 2), T([[0, 0, 0], 5], 3), T([randInts(10, 20000, 0, 1), 200], undefined, 'Large input')],
    ref: function longestOnes(a, k) { let l = 0, z = 0, best = 0; for (let r = 0; r < a.length; r++) { if (a[r] === 0) z++; while (z > k) if (a[l++] === 0) z--; best = Math.max(best, r - l + 1); } return best; },
  },
  {
    id: 713, summary: 'Count the contiguous subarrays whose product of elements is strictly less than k.', hints: ['Positive numbers: for each right end, the valid left ends form a contiguous range; add (r − l + 1).'],
    sig: 'numSubarrayProductLessThanK(nums: number[], k: number): number',
    cases: [T([[10, 5, 2, 6], 100], 8), T([[1, 2, 3], 0], 0), T([[1, 1, 1], 2], 6), T([[5], 6], 1), T([[10, 9, 10, 4, 3, 8, 3, 3, 6, 2, 10, 10, 9, 3], 19], 18), T([randInts(11, 20000, 1, 3), 1000], undefined, 'Large input')],
    ref: function numSubarrayProductLessThanK(a, k) { if (k <= 1) return 0; let p = 1, l = 0, c = 0; for (let r = 0; r < a.length; r++) { p *= a[r]; while (p >= k) p /= a[l++]; c += r - l + 1; } return c; },
  },
  {
    id: 904, summary: 'Trees in a row produce fruit types. Pick a contiguous run containing at most two distinct types; return the longest such run length.', hints: ['Longest window with at most 2 distinct values; track counts in a map.'],
    sig: 'totalFruit(fruits: number[]): number',
    cases: [T([[1, 2, 1]], 3), T([[0, 1, 2, 2]], 3), T([[1, 2, 3, 2, 2]], 4), T([[3, 3, 3, 1, 2, 1, 1, 2, 3, 3, 4]], 5), T([[1]], 1), T([randInts(12, 20000, 0, 5)], undefined, 'Large input')],
    ref: function totalFruit(f) { const m = new Map(); let l = 0, best = 0; for (let r = 0; r < f.length; r++) { m.set(f[r], (m.get(f[r]) || 0) + 1); while (m.size > 2) { m.set(f[l], m.get(f[l]) - 1); if (!m.get(f[l])) m.delete(f[l]); l++; } best = Math.max(best, r - l + 1); } return best; },
  },
];
