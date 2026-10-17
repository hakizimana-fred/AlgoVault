// @ts-nocheck
import { T, randInts, type Def } from './define.ts';

export const BITS: Def[] = [
  { id: 136, summary: 'Every value appears twice except one; find it using O(1) extra space.', hints: ['XOR cancels equal pairs.'], sig: 'singleNumber(nums: number[]): number',
    cases: [T([[2, 2, 1]], 1), T([[4, 1, 2, 1, 2]], 4), T([[1]], 1), T([[-1, -1, -2]], -2), T([(() => { const h = randInts(1, 10000, -30000, 30000); const u = [...new Set(h)]; return [...u, ...u, 123456]; })()], 123456, 'Large input')],
    ref: function singleNumber(a) { let x = 0; for (const n of a) x ^= n; return x; } },
  { id: 191, summary: 'Return the number of 1 bits in the 32-bit unsigned representation of n.', hints: ['n & (n − 1) clears the lowest set bit.'], sig: 'hammingWeight(n: number): number',
    cases: [T([11], 3), T([128], 1), T([2147483645], 30), T([0], 0), T([4294967295], 32), T([4294967293], 31)],
    ref: function hammingWeight(n) { let c = 0; n = n >>> 0; while (n) { c += n & 1; n >>>= 1; } return c; } },
  { id: 338, summary: 'Return an array ans of length n+1 where ans[i] is the number of 1 bits in i.', hints: ['ans[i] = ans[i >> 1] + (i & 1).'], sig: 'countBits(n: number): number[]',
    cases: [T([2], [0, 1, 1]), T([5], [0, 1, 1, 2, 1, 2]), T([0], [0]), T([1], [0, 1]), T([20000], undefined, 'Large input')],
    ref: function countBits(n) { const r = new Array(n + 1).fill(0); for (let i = 1; i <= n; i++) r[i] = r[i >> 1] + (i & 1); return r; } },
  { id: 190, summary: 'Reverse the bits of a 32-bit unsigned integer and return the result as an unsigned number.', hints: ['Shift the result left and OR in the lowest bit of n, 32 times; finish with >>> 0.'], sig: 'reverseBits(n: number): number',
    cases: [T([43261596], 964176192), T([4294967293], 3221225471), T([0], 0), T([1], 2147483648), T([4294967295], 4294967295), T([2147483648], 1)],
    ref: function reverseBits(n) { let r = 0; for (let i = 0; i < 32; i++) { r = (r << 1) | (n & 1); n >>>= 1; } return r >>> 0; } },
  { id: 268, summary: 'An array holds n distinct numbers from 0..n; return the missing one.', hints: ['Sum formula, or XOR indices with values.'], sig: 'missingNumber(nums: number[]): number',
    cases: [T([[3, 0, 1]], 2), T([[0, 1]], 2), T([[9, 6, 4, 2, 3, 5, 7, 0, 1]], 8), T([[0]], 1), T([[1]], 0), T([Array.from({ length: 20000 }, (_, i) => i).filter((x) => x !== 12345).sort((a, b) => (a * 31) % 20011 - (b * 31) % 20011)], 12345, 'Large input')],
    ref: function missingNumber(a) { let x = a.length; for (let i = 0; i < a.length; i++) x ^= i ^ a[i]; return x; } },
  { id: 371, summary: 'Add two integers without using + or −.', hints: ['XOR gives the sum without carries; AND shifted left gives the carry. Repeat until no carry (JS ints are 32-bit in bit ops).'], sig: 'getSum(a: number, b: number): number',
    cases: [T([1, 2], 3), T([2, 3], 5), T([-2, 3], 1), T([-1, 1], 0), T([-1000, -1000], -2000), T([1000, 1000], 2000), T([0, 0], 0)],
    ref: function getSum(a, b) { while (b !== 0) { const c = (a & b) << 1; a ^= b; b = c; } return a; } },
  { id: 7, summary: 'Reverse the digits of a signed 32-bit integer; return 0 if the result overflows the 32-bit signed range.', hints: ['Pop digits with % 10 and check bounds before multiplying.'], sig: 'reverse(x: number): number',
    cases: [T([123], 321), T([-123], -321), T([120], 21), T([0], 0), T([1534236469], 0), T([-2147483648], 0), T([2147483412], 2143847412), T([1463847412], 2147483641)],
    ref: function reverse(x) { const s = Math.sign(x); const r = Number(String(Math.abs(x)).split('').reverse().join('')) * s; return r < -(2 ** 31) || r > 2 ** 31 - 1 ? 0 : r === 0 ? 0 : r; } },
  { id: 202, summary: 'Repeatedly replace n by the sum of the squares of its digits; decide whether this reaches 1 (happy) or loops forever.', hints: ['Detect a cycle with a set or Floyd\'s algorithm.'], sig: 'isHappy(n: number): boolean',
    cases: [T([19], true), T([2], false), T([1], true), T([7], true), T([4], false), T([2147483647], false)],
    ref: function isHappy(n) { const f = (x) => { let s = 0; while (x) { const d = x % 10; s += d * d; x = Math.floor(x / 10); } return s; }; const seen = new Set(); while (n !== 1 && !seen.has(n)) { seen.add(n); n = f(n); } return n === 1; } },
];
