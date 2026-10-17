// @ts-nocheck
import { D, T, randInts, randStr, type Def } from './define.ts';

const bigTemps = randInts(1, 20000, 30, 100);

export const STACKS: Def[] = [
  {
    id: 20, summary: 'Given a string of brackets ()[]{}, decide whether every bracket is closed by the right type in the right order.', hints: ['Push openers; on a closer, the top of the stack must be its matching opener.'],
    sig: 'isValid(s: string): boolean',
    cases: [T(['()'], true), T(['()[]{}'], true), T(['(]'], false), T(['([)]'], false), T(['{[]}'], true), T(['('], false), T([')('], false), T(['(' .repeat(10000) + ')'.repeat(10000)], true, 'Deep nesting')],
    ref: function isValid(s) { const st = [], m = { ')': '(', ']': '[', '}': '{' }; for (const c of s) { if (m[c]) { if (st.pop() !== m[c]) return false; } else st.push(c); } return st.length === 0; },
  },
  {
    id: 155, summary: 'Design a stack that supports push, pop, top and retrieving the minimum element, each in O(1).', hints: ['Store, with each element, the minimum of the stack up to that point.'],
    design: { cls: 'MinStack', methods: ['push(val: number): void', 'pop(): void', 'top(): number', 'getMin(): number'] },
    cases: [D(['MinStack', 'push', 'push', 'push', 'getMin', 'pop', 'top', 'getMin'], [[], [-2], [0], [-3], [], [], [], []], [null, null, null, null, -3, null, 0, -2]),
      D(['MinStack', 'push', 'push', 'getMin', 'getMin', 'push', 'getMin', 'pop', 'getMin'], [[], [1], [1], [], [], [0], [], [], []], [null, null, null, 1, 1, null, 0, null, 1]),
      D(['MinStack', 'push', 'top', 'getMin', 'pop', 'push', 'getMin'], [[], [5], [], [], [], [7], []], [null, null, 5, 5, null, null, 7])],
    ref: class MinStack { constructor() { this.s = []; } push(v) { this.s.push([v, this.s.length ? Math.min(v, this.s[this.s.length - 1][1]) : v]); } pop() { this.s.pop(); } top() { return this.s[this.s.length - 1][0]; } getMin() { return this.s[this.s.length - 1][1]; } },
  },
  {
    id: 150, summary: 'Evaluate an arithmetic expression given in Reverse Polish Notation; integer division truncates toward zero.', hints: ['Push numbers; on an operator pop two operands (mind their order).'],
    sig: 'evalRPN(tokens: string[]): number',
    cases: [T([['2', '1', '+', '3', '*']], 9), T([['4', '13', '5', '/', '+']], 6), T([['10', '6', '9', '3', '+', '-11', '*', '/', '*', '17', '+', '5', '+']], 22), T([['7', '-2', '/']], -3), T([['-7', '2', '/']], -3), T([['3']], 3)],
    ref: function evalRPN(t) { const s = []; for (const x of t) { if (['+', '-', '*', '/'].includes(x)) { const b = s.pop(), a = s.pop(); s.push(x === '+' ? a + b : x === '-' ? a - b : x === '*' ? a * b : Math.trunc(a / b)); } else s.push(Number(x)); } return s[0]; },
  },
  {
    id: 739, summary: 'For each day, return how many days you must wait for a warmer temperature (0 if never).', hints: ['Monotonic stack of indices with decreasing temperatures; pop while the new day is warmer.'],
    sig: 'dailyTemperatures(temperatures: number[]): number[]',
    cases: [T([[73, 74, 75, 71, 69, 72, 76, 73]], [1, 1, 4, 2, 1, 1, 0, 0]), T([[30, 40, 50, 60]], [1, 1, 1, 0]), T([[30, 60, 90]], [1, 1, 0]), T([[90, 80, 70]], [0, 0, 0]), T([[50]], [0]), T([bigTemps], undefined, 'Large input')],
    ref: function dailyTemperatures(t) { const r = new Array(t.length).fill(0), st = []; for (let i = 0; i < t.length; i++) { while (st.length && t[st[st.length - 1]] < t[i]) { const j = st.pop(); r[j] = i - j; } st.push(i); } return r; },
  },
  {
    id: 853, summary: 'Cars at given positions drive to a target at fixed speeds and cannot pass; a car that catches up joins the fleet ahead at its speed. Count the fleets that arrive.', hints: ['Sort by position descending and compute arrival times; a car slower to arrive than the one ahead forms a new fleet.'],
    sig: 'carFleet(target: number, position: number[], speed: number[]): number',
    cases: [T([12, [10, 8, 0, 5, 3], [2, 4, 1, 1, 3]], 3), T([10, [3], [3]], 1), T([100, [0, 2, 4], [4, 2, 1]], 1), T([10, [6, 8], [3, 2]], 2), T([20, [0, 5, 10, 15], [5, 4, 3, 2]], 4)],
    ref: function carFleet(target, pos, sp) { const c = pos.map((p, i) => [p, (target - p) / sp[i]]).sort((a, b) => b[0] - a[0]); let f = 0, cur = 0; for (const [, t] of c) if (t > cur) { f++; cur = t; } return f; },
  },
  {
    id: 84, summary: 'Given bar heights of a histogram (width 1), return the area of the largest rectangle that fits inside it.', hints: ['Monotonic increasing stack: when a lower bar arrives, pop and compute the rectangle that ends there.'],
    sig: 'largestRectangleArea(heights: number[]): number',
    cases: [T([[2, 1, 5, 6, 2, 3]], 10), T([[2, 4]], 4), T([[1]], 1), T([[2, 2, 2]], 6), T([[6, 5, 4, 3, 2, 1]], 12), T([[0, 9]], 9), T([randInts(2, 20000, 0, 10000)], undefined, 'Large input')],
    ref: function largestRectangleArea(h) { const st = []; let best = 0; h = [...h, 0]; for (let i = 0; i < h.length; i++) { while (st.length && h[st[st.length - 1]] >= h[i]) { const ht = h[st.pop()]; const l = st.length ? st[st.length - 1] : -1; best = Math.max(best, ht * (i - l - 1)); } st.push(i); } return best; },
  },
  {
    id: 232, summary: 'Implement a FIFO queue using only two stacks (push, pop, peek, empty).', hints: ['Keep an input stack and an output stack; refill the output stack from the input only when it is empty.'],
    design: { cls: 'MyQueue', methods: ['push(x: number): void', 'pop(): number', 'peek(): number', 'empty(): boolean'] },
    cases: [D(['MyQueue', 'push', 'push', 'peek', 'pop', 'empty'], [[], [1], [2], [], [], []], [null, null, null, 1, 1, false]),
      D(['MyQueue', 'empty', 'push', 'pop', 'empty'], [[], [], [9], [], []], [null, true, null, 9, true]),
      D(['MyQueue', 'push', 'push', 'push', 'pop', 'push', 'pop', 'pop', 'pop', 'empty'], [[], [1], [2], [3], [], [4], [], [], [], []], [null, null, null, null, 1, null, 2, 3, 4, true])],
    ref: class MyQueue { constructor() { this.i = []; this.o = []; } push(x) { this.i.push(x); } _m() { if (!this.o.length) while (this.i.length) this.o.push(this.i.pop()); } pop() { this._m(); return this.o.pop(); } peek() { this._m(); return this.o[this.o.length - 1]; } empty() { return !this.i.length && !this.o.length; } },
  },
  {
    id: 225, summary: 'Implement a LIFO stack using only queue operations (push, pop, top, empty).', hints: ['After pushing, rotate the queue so the newest element is at the front.'],
    design: { cls: 'MyStack', methods: ['push(x: number): void', 'pop(): number', 'top(): number', 'empty(): boolean'] },
    cases: [D(['MyStack', 'push', 'push', 'top', 'pop', 'empty'], [[], [1], [2], [], [], []], [null, null, null, 2, 2, false]),
      D(['MyStack', 'empty', 'push', 'pop', 'empty'], [[], [], [4], [], []], [null, true, null, 4, true]),
      D(['MyStack', 'push', 'push', 'push', 'pop', 'top', 'push', 'top'], [[], [1], [2], [3], [], [], [9], []], [null, null, null, null, 3, 2, null, 9])],
    ref: class MyStack { constructor() { this.q = []; } push(x) { this.q.push(x); for (let i = 0; i < this.q.length - 1; i++) this.q.push(this.q.shift()); } pop() { return this.q.shift(); } top() { return this.q[0]; } empty() { return !this.q.length; } },
  },
  {
    id: 496, summary: 'For each value in nums1 (a subset of nums2), find the first greater value to its right in nums2, or -1.', hints: ['Precompute next-greater for nums2 with a monotonic stack and a map.'],
    sig: 'nextGreaterElement(nums1: number[], nums2: number[]): number[]',
    cases: [T([[4, 1, 2], [1, 3, 4, 2]], [-1, 3, -1]), T([[2, 4], [1, 2, 3, 4]], [3, -1]), T([[1], [1]], [-1]), T([[3, 1], [1, 2, 3, 4, 5]], [4, 2]), T([[5, 4, 3], [5, 4, 3, 2, 1]], [-1, -1, -1])],
    ref: function nextGreaterElement(a, b) { const m = new Map(), st = []; for (const x of b) { while (st.length && st[st.length - 1] < x) m.set(st.pop(), x); st.push(x); } return a.map((x) => m.get(x) ?? -1); },
  },
  {
    id: 901, summary: 'Design a spanner: next(price) returns the number of consecutive days up to and including today with price ≤ today\'s price.', hints: ['Stack of (price, span) pairs; merge spans of smaller or equal prices.'],
    design: { cls: 'StockSpanner', methods: ['next(price: number): number'] },
    cases: [D(['StockSpanner', 'next', 'next', 'next', 'next', 'next', 'next', 'next'], [[], [100], [80], [60], [70], [60], [75], [85]], [null, 1, 1, 1, 2, 1, 4, 6]),
      D(['StockSpanner', 'next', 'next', 'next'], [[], [5], [5], [5]], [null, 1, 2, 3]), D(['StockSpanner', 'next', 'next', 'next'], [[], [3], [2], [1]], [null, 1, 1, 1])],
    ref: class StockSpanner { constructor() { this.s = []; } next(p) { let span = 1; while (this.s.length && this.s[this.s.length - 1][0] <= p) span += this.s.pop()[1]; this.s.push([p, span]); return span; } },
  },
  {
    id: 71, summary: 'Convert an absolute Unix path to its canonical form (resolve ".", "..", repeated slashes, no trailing slash).', hints: ['Split on "/" and use a stack: ignore "" and ".", pop on "..", push names.'],
    sig: 'simplifyPath(path: string): string',
    cases: [T(['/home/'], '/home'), T(['/../'], '/'), T(['/home//foo/'], '/home/foo'), T(['/a/./b/../../c/'], '/c'), T(['/...'], '/...'), T(['/a//b////c/d//././/..'], '/a/b/c'), T(['/'], '/')],
    ref: function simplifyPath(p) { const st = []; for (const x of p.split('/')) { if (x === '' || x === '.') continue; if (x === '..') st.pop(); else st.push(x); } return '/' + st.join('/'); },
  },
  {
    id: 394, summary: 'Decode a string with the rule k[encoded] meaning "encoded" repeated k times; rules may nest.', hints: ['Use a stack of (string so far, repeat count) when you see "[" and unwind at "]".'],
    sig: 'decodeString(s: string): string',
    cases: [T(['3[a]2[bc]'], 'aaabcbc'), T(['3[a2[c]]'], 'accaccacc'), T(['2[abc]3[cd]ef'], 'abcabccdcdcdef'), T(['abc'], 'abc'), T(['10[a]'], 'aaaaaaaaaa'), T(['2[2[2[a]]]'], 'aaaaaaaa')],
    ref: function decodeString(s) { const st = []; let cur = '', n = 0; for (const c of s) { if (c >= '0' && c <= '9') n = n * 10 + +c; else if (c === '[') { st.push([cur, n]); cur = ''; n = 0; } else if (c === ']') { const [prev, k] = st.pop(); cur = prev + cur.repeat(k); } else cur += c; } return cur; },
  },
];
