// @ts-nocheck
import { D, NODE_CLASS_RANDOM, T, randInts, type Def } from './define.ts';

const L = (seed, n, lo = -100, hi = 100) => randInts(seed, n, lo, hi);
const sortedL = (seed, n) => L(seed, n, -1000, 1000).sort((a, b) => a - b);

export const LISTS: Def[] = [
  {
    id: 206, summary: 'Reverse a singly linked list and return the new head.', hints: ['Walk the list keeping prev/current; flip each next pointer.'],
    sig: 'reverseList(head: ListNode | null): ListNode | null', inAdapters: ['list'], outAdapter: 'list',
    cases: [T([[1, 2, 3, 4, 5]], [5, 4, 3, 2, 1]), T([[1, 2]], [2, 1]), T([[]], []), T([[7]], [7]), T([L(1, 5000)], undefined, 'Long list')],
    ref: function reverseList(h) { let p = null; while (h) { const n = h.next; h.next = p; p = h; h = n; } return p; },
  },
  {
    id: 21, summary: 'Merge two sorted linked lists into one sorted list and return its head.', hints: ['Use a dummy head and always append the smaller front node.'],
    sig: 'mergeTwoLists(list1: ListNode | null, list2: ListNode | null): ListNode | null', inAdapters: ['list', 'list'], outAdapter: 'list',
    cases: [T([[1, 2, 4], [1, 3, 4]], [1, 1, 2, 3, 4, 4]), T([[], []], []), T([[], [0]], [0]), T([[5], []], [5]), T([[1, 1, 1], [1, 1]], [1, 1, 1, 1, 1]), T([sortedL(2, 3000), sortedL(3, 3000)], undefined, 'Long lists')],
    ref: function mergeTwoLists(a, b) { const d = new ListNode(0); let t = d; while (a && b) { if (a.val <= b.val) { t.next = a; a = a.next; } else { t.next = b; b = b.next; } t = t.next; } t.next = a || b; return d.next; },
  },
  {
    id: 141, summary: 'Decide whether a linked list contains a cycle. (In tests the cycle is described by pos, the index the tail links back to, or -1.)', hints: ['Fast and slow pointers meet inside a cycle.'],
    sig: 'hasCycle(head: ListNode | null): boolean', inAdapters: ['listCycle'],
    cases: [T([[[3, 2, 0, -4], 1]], true), T([[[1, 2], 0]], true), T([[[1], -1]], false), T([[[], -1]], false), T([[[1, 2, 3, 4], -1]], false), T([[[1], 0]], true), T([[L(5, 5000), 2500]], true, 'Long list')],
    ref: function hasCycle(h) { let s = h, f = h; while (f && f.next) { s = s.next; f = f.next.next; if (s === f) return true; } return false; },
  },
  {
    id: 143, summary: 'Reorder L0→L1→…→Ln into L0→Ln→L1→Ln-1→… in place.', hints: ['Find the middle, reverse the second half, then interleave the two halves.'],
    sig: 'reorderList(head: ListNode | null): void', inAdapters: ['list'], inplace: 0,
    cases: [T([[1, 2, 3, 4]], [1, 4, 2, 3]), T([[1, 2, 3, 4, 5]], [1, 5, 2, 4, 3]), T([[1]], [1]), T([[1, 2]], [1, 2]), T([[1, 2, 3]], [1, 3, 2]), T([L(6, 5000)], undefined, 'Long list')],
    ref: function reorderList(h) { if (!h || !h.next) return; let s = h, f = h; while (f.next && f.next.next) { s = s.next; f = f.next.next; } let p = null, c = s.next; s.next = null; while (c) { const n = c.next; c.next = p; p = c; c = n; } let a = h, b = p; while (b) { const an = a.next, bn = b.next; a.next = b; b.next = an; a = an; b = bn; } },
  },
  {
    id: 19, summary: 'Remove the n-th node from the end of a linked list and return the head.', hints: ['Advance a lead pointer n steps, then move both until the lead hits the end.'],
    sig: 'removeNthFromEnd(head: ListNode | null, n: number): ListNode | null', inAdapters: ['list'], outAdapter: 'list',
    cases: [T([[1, 2, 3, 4, 5], 2], [1, 2, 3, 5]), T([[1], 1], []), T([[1, 2], 1], [1]), T([[1, 2], 2], [2]), T([[1, 2, 3], 3], [2, 3]), T([L(7, 5000), 2500], undefined, 'Long list')],
    ref: function removeNthFromEnd(h, n) { const d = new ListNode(0, h); let a = d, b = d; for (let i = 0; i < n; i++) b = b.next; while (b.next) { a = a.next; b = b.next; } a.next = a.next.next; return d.next; },
  },
  {
    id: 138, summary: 'Deep-copy a linked list in which every node also has a random pointer to any node (or null). Return the head of the copy; no node may be shared with the original.', hints: ['Map each original node to its copy, then wire next and random in a second pass.'],
    sig: 'copyRandomList(head: Node | null): Node | null', inAdapters: ['randomList'], outAdapter: 'randomList', prefix: NODE_CLASS_RANDOM,
    cases: [T([[[7, null], [13, 0], [11, 4], [10, 2], [1, 0]]], [[7, null], [13, 0], [11, 4], [10, 2], [1, 0]]), T([[[1, 1], [2, 1]]], [[1, 1], [2, 1]]), T([[[3, null], [3, 0], [3, null]]], [[3, null], [3, 0], [3, null]]), T([[]], []), T([[[1, 0]]], [[1, 0]])],
    ref: function copyRandomList(h) { if (!h) return null; const m = new Map(); for (let n = h; n; n = n.next) m.set(n, new Node(n.val)); for (let n = h; n; n = n.next) { m.get(n).next = n.next ? m.get(n.next) : null; m.get(n).random = n.random ? m.get(n.random) : null; } return m.get(h); },
  },
  {
    id: 2, summary: 'Two non-negative integers are stored as linked lists with digits in reverse order; return their sum as a list in the same form.', hints: ['Walk both lists adding digits plus a carry; do not forget a final carry.'],
    sig: 'addTwoNumbers(l1: ListNode | null, l2: ListNode | null): ListNode | null', inAdapters: ['list', 'list'], outAdapter: 'list',
    cases: [T([[2, 4, 3], [5, 6, 4]], [7, 0, 8]), T([[0], [0]], [0]), T([[9, 9, 9, 9, 9, 9, 9], [9, 9, 9, 9]], [8, 9, 9, 9, 0, 0, 0, 1]), T([[1], [9, 9]], [0, 0, 1]), T([L(8, 3000, 0, 9), L(9, 2000, 0, 9)], undefined, 'Long lists')],
    ref: function addTwoNumbers(a, b) { const d = new ListNode(0); let t = d, c = 0; while (a || b || c) { const s = (a ? a.val : 0) + (b ? b.val : 0) + c; c = Math.floor(s / 10); t.next = new ListNode(s % 10); t = t.next; a = a && a.next; b = b && b.next; } return d.next; },
  },
  {
    id: 287, summary: 'An array of n+1 integers in [1, n] has exactly one repeated value (possibly many times). Find it without modifying the array and with O(1) extra space.', hints: ['Treat nums[i] as a pointer i → nums[i]; the duplicate is the entry of a cycle (Floyd).'],
    sig: 'findDuplicate(nums: number[]): number',
    cases: [T([[1, 3, 4, 2, 2]], 2), T([[3, 1, 3, 4, 2]], 3), T([[3, 3, 3, 3, 3]], 3), T([[1, 1]], 1), T([[2, 2, 2, 2, 2]], 2), T([(() => { const a = Array.from({ length: 20000 }, (_, i) => i + 1); a.push(777); return a.sort((x, y) => (x * 7919) % 20011 - (y * 7919) % 20011); })()], 777, 'Large input')],
    ref: function findDuplicate(a) { let s = a[0], f = a[0]; do { s = a[s]; f = a[a[f]]; } while (s !== f); s = a[0]; while (s !== f) { s = a[s]; f = a[f]; } return s; },
  },
  {
    id: 146, summary: 'Design a Least Recently Used cache with get and put in O(1); put evicts the least recently used key when over capacity.', hints: ['Hash map for lookup plus a doubly linked list (or a Map, which keeps insertion order) for recency.'],
    design: { cls: 'LRUCache', ctor: 'constructor(capacity: number)', methods: ['get(key: number): number', 'put(key: number, value: number): void'] },
    cases: [D(['LRUCache', 'put', 'put', 'get', 'put', 'get', 'put', 'get', 'get', 'get'], [[2], [1, 1], [2, 2], [1], [3, 3], [2], [4, 4], [1], [3], [4]], [null, null, null, 1, null, -1, null, -1, 3, 4]),
      D(['LRUCache', 'put', 'get', 'put', 'get', 'get'], [[1], [2, 1], [2], [3, 2], [2], [3]], [null, null, 1, null, -1, 2]),
      D(['LRUCache', 'put', 'put', 'put', 'get', 'put', 'get', 'get'], [[2], [2, 1], [2, 2], [2, 3], [2], [1, 1], [2], [1]], [null, null, null, null, 3, null, 3, 1]),
      D(['LRUCache', 'put', 'put', 'get', 'put', 'get', 'get'], [[2], [2, 1], [1, 1], [2], [4, 1], [1], [2]], [null, null, null, 1, null, -1, 1])],
    ref: class LRUCache { constructor(c) { this.c = c; this.m = new Map(); } get(k) { if (!this.m.has(k)) return -1; const v = this.m.get(k); this.m.delete(k); this.m.set(k, v); return v; } put(k, v) { if (this.m.has(k)) this.m.delete(k); this.m.set(k, v); if (this.m.size > this.c) this.m.delete(this.m.keys().next().value); } },
  },
  {
    id: 23, summary: 'Merge k sorted linked lists into one sorted list.', hints: ['Repeatedly merge pairs (divide and conquer) or keep a min-heap of list heads.'],
    sig: 'mergeKLists(lists: Array<ListNode | null>): ListNode | null', inAdapters: ['listArray'], outAdapter: 'list',
    cases: [T([[[1, 4, 5], [1, 3, 4], [2, 6]]], [1, 1, 2, 3, 4, 4, 5, 6]), T([[]], []), T([[[]]], []), T([[[], [1], []]], [1]), T([[[5], [4], [3], [2], [1]]], [1, 2, 3, 4, 5]), T([[sortedL(11, 800), sortedL(12, 800), sortedL(13, 800), sortedL(14, 800)]], undefined, 'Four long lists')],
    ref: function mergeKLists(ls) { const two = (a, b) => { const d = new ListNode(0); let t = d; while (a && b) { if (a.val <= b.val) { t.next = a; a = a.next; } else { t.next = b; b = b.next; } t = t.next; } t.next = a || b; return d.next; }; if (!ls.length) return null; while (ls.length > 1) { const nx = []; for (let i = 0; i < ls.length; i += 2) nx.push(i + 1 < ls.length ? two(ls[i], ls[i + 1]) : ls[i]); ls = nx; } return ls[0]; },
  },
  {
    id: 25, summary: 'Reverse the nodes of a linked list k at a time; a final group shorter than k stays as is.', hints: ['Check that k nodes remain, reverse them, then reconnect with the previous group tail.'],
    sig: 'reverseKGroup(head: ListNode | null, k: number): ListNode | null', inAdapters: ['list'], outAdapter: 'list',
    cases: [T([[1, 2, 3, 4, 5], 2], [2, 1, 4, 3, 5]), T([[1, 2, 3, 4, 5], 3], [3, 2, 1, 4, 5]), T([[1, 2, 3], 1], [1, 2, 3]), T([[1, 2], 2], [2, 1]), T([[1], 1], [1]), T([[1, 2, 3, 4, 5, 6], 6], [6, 5, 4, 3, 2, 1]), T([L(15, 5000), 7], undefined, 'Long list')],
    ref: function reverseKGroup(h, k) { const d = new ListNode(0, h); let prev = d; for (;;) { let kth = prev; for (let i = 0; i < k && kth; i++) kth = kth.next; if (!kth) break; const nextGroup = kth.next; let p = nextGroup, c = prev.next; while (c !== nextGroup) { const n = c.next; c.next = p; p = c; c = n; } const first = prev.next; prev.next = kth; prev = first; } return d.next; },
  },
  {
    id: 61, summary: 'Rotate a linked list to the right by k places.', hints: ['Close the list into a ring, then cut it at length − (k mod length).'],
    sig: 'rotateRight(head: ListNode | null, k: number): ListNode | null', inAdapters: ['list'], outAdapter: 'list',
    cases: [T([[1, 2, 3, 4, 5], 2], [4, 5, 1, 2, 3]), T([[0, 1, 2], 4], [2, 0, 1]), T([[], 3], []), T([[1], 99], [1]), T([[1, 2], 0], [1, 2]), T([[1, 2, 3], 3], [1, 2, 3]), T([L(16, 5000), 1000000000], undefined, 'Huge k')],
    ref: function rotateRight(h, k) { if (!h || !h.next) return h; let n = 1, t = h; while (t.next) { t = t.next; n++; } k %= n; if (!k) return h; t.next = h; let c = h; for (let i = 0; i < n - k - 1; i++) c = c.next; const nh = c.next; c.next = null; return nh; },
  },
];
