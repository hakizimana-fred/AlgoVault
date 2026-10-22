// Data Structure Playground: small, readable implementations used by the interactive labs.
// Every operation returns an OpResult whose `steps` explain what actually happened (comparisons, shifts, probes…),
// so the UI shows real behaviour rather than a canned animation. These are teaching implementations: see each
// structure's `simplification` note for how it differs from production code.

export interface OpResult<T = unknown> { ok: boolean; value?: T; message: string; steps: string[] }
const ok = <T,>(message: string, steps: string[], value?: T): OpResult<T> => ({ ok: true, message, steps, value });
const fail = (message: string, steps: string[] = []): OpResult<never> => ({ ok: false, message, steps });

// ============================== Array ==============================
export class ArrayLab {
  a: number[];
  constructor(init: number[] = [4, 8, 15, 16, 23]) { this.a = [...init]; }
  read(i: number): OpResult<number> {
    if (!Number.isInteger(i) || i < 0 || i >= this.a.length) return fail(`Index ${i} is out of range 0…${this.a.length - 1}`);
    return ok(`a[${i}] = ${this.a[i]}`, ['Arrays compute the address as base + i × size: one step, O(1).'], this.a[i]);
  }
  update(i: number, v: number): OpResult {
    if (!Number.isInteger(i) || i < 0 || i >= this.a.length) return fail(`Index ${i} is out of range`);
    const old = this.a[i]!; this.a[i] = v; return ok(`a[${i}]: ${old} → ${v}`, ['Overwrote one slot: O(1).']);
  }
  insert(i: number, v: number): OpResult {
    if (!Number.isInteger(i) || i < 0 || i > this.a.length) return fail(`Insert index must be 0…${this.a.length}`);
    const steps: string[] = [];
    for (let k = this.a.length - 1; k >= i; k--) steps.push(`shift a[${k}] = ${this.a[k]} right to index ${k + 1}`);
    this.a.splice(i, 0, v);
    steps.push(`write ${v} at index ${i}`);
    return ok(`Inserted ${v} at ${i}; shifted ${this.a.length - 1 - i} element(s)`, steps);
  }
  delete(i: number): OpResult<number> {
    if (!Number.isInteger(i) || i < 0 || i >= this.a.length) return fail(`Index ${i} is out of range`);
    const steps: string[] = [`remove a[${i}] = ${this.a[i]}`];
    for (let k = i + 1; k < this.a.length; k++) steps.push(`shift a[${k}] = ${this.a[k]} left to index ${k - 1}`);
    const [v] = this.a.splice(i, 1);
    return ok(`Deleted ${v}; shifted ${this.a.length - i} element(s)`, steps, v);
  }
  search(v: number): OpResult<number> {
    const steps: string[] = [];
    for (let i = 0; i < this.a.length; i++) { steps.push(`compare a[${i}] = ${this.a[i]} with ${v}`); if (this.a[i] === v) return ok(`Found ${v} at index ${i} after ${i + 1} comparison(s)`, steps, i); }
    return ok(`${v} is not present (${this.a.length} comparison(s))`, steps, -1);
  }
}

// ============================== Hash map (separate chaining) ==============================
export function hashString(key: string): number { let h = 5381; for (let i = 0; i < key.length; i++) h = ((h << 5) + h + key.charCodeAt(i)) >>> 0; return h; }

export class HashMapLab {
  buckets: [string, string][][];
  size = 0;
  autoResize: boolean;
  constructor(capacity = 8, autoResize = true) { this.buckets = Array.from({ length: capacity }, () => []); this.autoResize = autoResize; }
  get capacity(): number { return this.buckets.length; }
  get loadFactor(): number { return this.size / this.capacity; }
  index(key: string): number { return hashString(key) % this.capacity; }
  put(key: string, value: string): OpResult {
    const steps: string[] = []; const b = this.index(key);
    steps.push(`hash("${key}") = ${hashString(key)}; ${hashString(key)} mod ${this.capacity} = bucket ${b}`);
    const chain = this.buckets[b]!;
    for (const e of chain) { steps.push(`compare with "${e[0]}"`); if (e[0] === key) { e[1] = value; return ok(`Updated "${key}"`, steps); } }
    if (chain.length > 0) steps.push(`collision: bucket ${b} already holds ${chain.length} key(s); appending to the chain`);
    chain.push([key, value]); this.size++;
    let msg = `Stored "${key}" in bucket ${b}`;
    if (this.autoResize && this.loadFactor > 0.75) { steps.push(`load factor ${this.loadFactor.toFixed(2)} > 0.75: doubling capacity ${this.capacity} → ${this.capacity * 2} and re-hashing every key`); this.resize(this.capacity * 2); msg += ' (table resized)'; }
    return ok(msg, steps);
  }
  private resize(cap: number): void { const old = this.buckets.flat(); this.buckets = Array.from({ length: cap }, () => []); for (const [k, v] of old) this.buckets[this.index(k)]!.push([k, v]); }
  get(key: string): OpResult<string | undefined> {
    const b = this.index(key); const steps = [`hash("${key}") mod ${this.capacity} = bucket ${b}`];
    for (const e of this.buckets[b]!) { steps.push(`compare with "${e[0]}"`); if (e[0] === key) return ok(`"${key}" → ${e[1]}`, steps, e[1]); }
    return ok(`"${key}" not found`, steps, undefined);
  }
  delete(key: string): OpResult {
    const b = this.index(key); const chain = this.buckets[b]!; const steps = [`hash("${key}") mod ${this.capacity} = bucket ${b}`];
    for (let i = 0; i < chain.length; i++) { steps.push(`compare with "${chain[i]![0]}"`); if (chain[i]![0] === key) { chain.splice(i, 1); this.size--; return ok(`Deleted "${key}"`, steps); } }
    return fail(`"${key}" not found`, steps);
  }
  longestChain(): number { return Math.max(0, ...this.buckets.map((b) => b.length)); }
}

// ============================== Linked list ==============================
export interface LNode { id: number; val: number; next: LNode | null }
export class LinkedListLab {
  head: LNode | null = null; private nextId = 1;
  constructor(init: number[] = [1, 2, 3, 4]) { for (const v of init) this.insertTail(v); }
  private mk(val: number): LNode { return { id: this.nextId++, val, next: null }; }
  nodes(limit = 200): LNode[] { const out: LNode[] = []; const seen = new Set<LNode>(); for (let n = this.head; n && !seen.has(n) && out.length < limit; n = n.next) { seen.add(n); out.push(n); } return out; }
  hasCycleStructure(): boolean { const seen = new Set<LNode>(); for (let n = this.head; n; n = n.next) { if (seen.has(n)) return true; seen.add(n); } return false; }
  insertHead(v: number): OpResult { const n = this.mk(v); n.next = this.head; this.head = n; return ok(`Inserted ${v} at the head`, [`new node(${v}).next = old head`, 'head = new node  (O(1))']); }
  insertTail(v: number): OpResult {
    const n = this.mk(v); if (!this.head) { this.head = n; return ok(`List was empty; ${v} is the head`, ['head = new node']); }
    const steps: string[] = []; let cur = this.head; const seen = new Set<LNode>();
    while (cur.next && !seen.has(cur)) { seen.add(cur); steps.push(`walk past ${cur.val}`); cur = cur.next; }
    if (seen.has(cur)) return fail('The list contains a cycle; there is no tail.', steps);
    cur.next = n; steps.push(`${cur.val}.next = new node(${v})  (walked ${steps.length} node(s): O(n) without a tail pointer)`);
    return ok(`Appended ${v}`, steps);
  }
  insertAt(i: number, v: number): OpResult {
    if (i <= 0) return this.insertHead(v);
    let cur = this.head; const steps: string[] = [];
    for (let k = 0; k < i - 1 && cur; k++) { steps.push(`walk past ${cur.val}`); cur = cur.next; }
    if (!cur) return fail(`Index ${i} is past the end`, steps);
    const n = this.mk(v); n.next = cur.next; cur.next = n; steps.push(`new.next = ${cur.val}.next; ${cur.val}.next = new node(${v})`);
    return ok(`Inserted ${v} at index ${i}`, steps);
  }
  delete(v: number): OpResult {
    if (!this.head) return fail('List is empty');
    const steps: string[] = [];
    if (this.head.val === v) { this.head = this.head.next; return ok(`Deleted head ${v}`, ['head = head.next']); }
    let cur = this.head; const seen = new Set<LNode>();
    while (cur.next && !seen.has(cur)) { seen.add(cur); steps.push(`check ${cur.next.val}`); if (cur.next.val === v) { cur.next = cur.next.next; steps.push(`${cur.val}.next = ${cur.val}.next.next`); return ok(`Deleted ${v}`, steps); } cur = cur.next; }
    return fail(`${v} not found`, steps);
  }
  reverse(): OpResult {
    if (this.hasCycleStructure()) return fail('Cannot reverse a list with a cycle: break the cycle first.');
    const steps: string[] = []; let prev: LNode | null = null; let cur = this.head;
    while (cur) {
      const next: LNode | null = cur.next;
      steps.push(`node ${cur.val}: save next = ${next ? next.val : 'null'}; ${cur.val}.next = ${prev ? prev.val : 'null'}; prev = ${cur.val}`);
      cur.next = prev; prev = cur; cur = next;
    }
    this.head = prev; return ok('Reversed in place (O(n) time, O(1) space)', steps);
  }
  makeCycle(toIndex: number): OpResult {
    const ns = this.nodes(); if (ns.length === 0) return fail('List is empty');
    if (toIndex < 0 || toIndex >= ns.length) return fail(`Index must be 0…${ns.length - 1}`);
    ns[ns.length - 1]!.next = ns[toIndex]!; return ok(`Tail now points back to index ${toIndex}`, [`${ns[ns.length - 1]!.val}.next = ${ns[toIndex]!.val}`]);
  }
  breakCycle(): OpResult { const seen = new Set<LNode>(); let last: LNode | null = null; for (let n = this.head; n && !seen.has(n); n = n.next) { seen.add(n); last = n; } if (last && last.next) { last.next = null; return ok('Cycle removed', []); } return fail('No cycle'); }
  /** Floyd's tortoise and hare, with a trace. */
  detectCycle(): OpResult<boolean> {
    const steps: string[] = []; let slow = this.head, fast = this.head; let round = 0;
    while (fast && fast.next) {
      slow = slow!.next; fast = fast.next.next; round++;
      steps.push(`round ${round}: slow at ${slow ? slow.val : 'null'}, fast at ${fast ? fast.val : 'null'}`);
      if (slow === fast) return ok(`Cycle detected: pointers met at ${slow!.val}`, steps, true);
    }
    return ok('No cycle: fast reached the end', steps, false);
  }
}

// ============================== Stack and queue ==============================
export class StackLab {
  a: number[] = [];
  push(v: number): OpResult { this.a.push(v); return ok(`Pushed ${v}`, [`top is now ${v}  (O(1))`]); }
  pop(): OpResult<number> { if (!this.a.length) return fail('Stack underflow: nothing to pop'); const v = this.a.pop()!; return ok(`Popped ${v}`, [`top is now ${this.a.length ? this.a[this.a.length - 1] : 'empty'}`], v); }
  peek(): OpResult<number> { if (!this.a.length) return fail('Stack is empty'); return ok(`Top is ${this.a[this.a.length - 1]}`, [], this.a[this.a.length - 1]); }
}
export class QueueLab {
  private buf: (number | undefined)[]; private head = 0; size = 0;
  capacity: number;
  constructor(capacity = 8) { this.capacity = capacity; this.buf = new Array(capacity).fill(undefined); }
  get slots(): (number | undefined)[] { return this.buf; }
  get headIndex(): number { return this.head; }
  get tailIndex(): number { return (this.head + this.size) % this.capacity; }
  items(): number[] { return Array.from({ length: this.size }, (_, i) => this.buf[(this.head + i) % this.capacity]!); }
  enqueue(v: number): OpResult {
    if (this.size === this.capacity) return fail(`Queue full (capacity ${this.capacity})`);
    const at = this.tailIndex; this.buf[at] = v; this.size++;
    return ok(`Enqueued ${v}`, [`write at slot ${at} (tail wraps around with mod ${this.capacity})`]);
  }
  dequeue(): OpResult<number> {
    if (!this.size) return fail('Queue empty: nothing to dequeue');
    const v = this.buf[this.head]!; this.buf[this.head] = undefined; const was = this.head; this.head = (this.head + 1) % this.capacity; this.size--;
    return ok(`Dequeued ${v}`, [`read slot ${was}; head moves to slot ${this.head}`], v);
  }
  peek(): OpResult<number> { if (!this.size) return fail('Queue is empty'); return ok(`Front is ${this.buf[this.head]}`, [], this.buf[this.head]!); }
}

// ============================== Binary search tree ==============================
export interface TNode { val: number; left: TNode | null; right: TNode | null }
export class BSTLab {
  root: TNode | null = null;
  constructor(init: number[] = [50, 30, 70, 20, 40, 60, 80]) { for (const v of init) this.insert(v); }
  insert(v: number): OpResult {
    const steps: string[] = [];
    if (!this.root) { this.root = { val: v, left: null, right: null }; return ok(`${v} is the root`, ['tree was empty']); }
    let cur = this.root;
    for (;;) {
      if (v === cur.val) return fail(`${v} already exists (this lab does not store duplicates)`, steps);
      const dir = v < cur.val ? 'left' : 'right';
      steps.push(`${v} ${v < cur.val ? '<' : '>'} ${cur.val}: go ${dir}`);
      if (!cur[dir]) { cur[dir] = { val: v, left: null, right: null }; steps.push(`empty spot: attach ${v} as the ${dir} child of ${cur.val}`); return ok(`Inserted ${v}`, steps); }
      cur = cur[dir]!;
    }
  }
  search(v: number): OpResult<boolean> {
    const steps: string[] = []; let cur = this.root;
    while (cur) { if (v === cur.val) { steps.push(`${v} = ${cur.val}: found`); return ok(`Found ${v} (${steps.length} comparison(s))`, steps, true); } steps.push(`${v} ${v < cur.val ? '<' : '>'} ${cur.val}: go ${v < cur.val ? 'left' : 'right'}`); cur = v < cur.val ? cur.left : cur.right; }
    steps.push('reached an empty spot'); return ok(`${v} is not in the tree`, steps, false);
  }
  delete(v: number): OpResult {
    const steps: string[] = []; let found = false;
    const del = (n: TNode | null, x: number): TNode | null => {
      if (!n) return null;
      if (x < n.val) { steps.push(`${x} < ${n.val}: go left`); n.left = del(n.left, x); return n; }
      if (x > n.val) { steps.push(`${x} > ${n.val}: go right`); n.right = del(n.right, x); return n; }
      found = true;
      if (!n.left && !n.right) { steps.push(`${x} is a leaf: remove it`); return null; }
      if (!n.left) { steps.push(`${x} has only a right child: replace it with that child`); return n.right; }
      if (!n.right) { steps.push(`${x} has only a left child: replace it with that child`); return n.left; }
      let s = n.right; while (s.left) s = s.left;
      steps.push(`${x} has two children: copy its in-order successor ${s.val} (smallest in the right subtree) here, then delete that node`);
      n.val = s.val; n.right = del(n.right, s.val); return n;
    };
    this.root = del(this.root, v);
    return found ? ok(`Deleted ${v}`, steps) : fail(`${v} not found`, steps);
  }
  traverse(kind: 'inorder' | 'preorder' | 'postorder' | 'level'): number[] {
    const out: number[] = [];
    const go = (n: TNode | null) => { if (!n) return; if (kind === 'preorder') out.push(n.val); go(n.left); if (kind === 'inorder') out.push(n.val); go(n.right); if (kind === 'postorder') out.push(n.val); };
    if (kind === 'level') { const q = this.root ? [this.root] : []; for (let i = 0; i < q.length; i++) { out.push(q[i]!.val); if (q[i]!.left) q.push(q[i]!.left!); if (q[i]!.right) q.push(q[i]!.right!); } } else go(this.root);
    return out;
  }
  height(n: TNode | null = this.root): number { return n ? 1 + Math.max(this.height(n.left), this.height(n.right)) : 0; }
  /** AVL-style balance: every node's subtrees differ in height by at most 1. */
  isBalanced(): boolean { const ok2 = (n: TNode | null): number => { if (!n) return 0; const l = ok2(n.left), r = ok2(n.right); return l < 0 || r < 0 || Math.abs(l - r) > 1 ? -1 : 1 + Math.max(l, r); }; return ok2(this.root) >= 0; }
  size(): number { return this.traverse('inorder').length; }
}

// ============================== Binary heap ==============================
export class HeapLab {
  a: number[] = [];
  kind: 'min' | 'max';
  constructor(kind: 'min' | 'max' = 'min', init: number[] = []) { this.kind = kind; for (const v of init) this.insert(v); }
  private before(x: number, y: number): boolean { return this.kind === 'min' ? x < y : x > y; }
  insert(v: number): OpResult {
    const steps = [`append ${v} at index ${this.a.length}`]; this.a.push(v); let i = this.a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (this.before(this.a[i]!, this.a[p]!)) { steps.push(`sift up: ${this.a[i]} ${this.kind === 'min' ? '<' : '>'} parent ${this.a[p]}: swap (index ${i} ↔ ${p})`); [this.a[i], this.a[p]] = [this.a[p]!, this.a[i]!]; i = p; } else { steps.push(`parent ${this.a[p]} is in order: stop`); break; } }
    return ok(`Inserted ${v}`, steps);
  }
  extract(): OpResult<number> {
    if (!this.a.length) return fail('Heap is empty');
    const top = this.a[0]!; const last = this.a.pop()!; const steps = [`remove the root ${top}`];
    if (this.a.length) {
      this.a[0] = last; steps.push(`move last element ${last} to the root`); let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let best = i;
        if (l < this.a.length && this.before(this.a[l]!, this.a[best]!)) best = l;
        if (r < this.a.length && this.before(this.a[r]!, this.a[best]!)) best = r;
        if (best === i) { steps.push(`${this.a[i]} is in order with its children: stop`); break; }
        steps.push(`sift down: swap ${this.a[i]} with the ${this.kind === 'min' ? 'smaller' : 'larger'} child ${this.a[best]} (index ${i} ↔ ${best})`); [this.a[i], this.a[best]] = [this.a[best]!, this.a[i]!]; i = best;
      }
    }
    return ok(`Extracted ${top}`, steps, top);
  }
  peek(): OpResult<number> { return this.a.length ? ok(`Top is ${this.a[0]}`, [], this.a[0]!) : fail('Heap is empty'); }
  /** Heap property holds for every parent/child pair. */
  valid(): boolean { for (let i = 1; i < this.a.length; i++) if (this.before(this.a[i]!, this.a[(i - 1) >> 1]!)) return false; return true; }
}

// ============================== Trie ==============================
export interface TrieNode { ch: string; end: boolean; kids: Map<string, TrieNode> }
export class TrieLab {
  root: TrieNode = { ch: '', end: false, kids: new Map() };
  insert(w: string): OpResult {
    if (!/^[a-z]+$/.test(w)) return fail('Use lowercase letters a–z only');
    const steps: string[] = []; let n = this.root;
    for (const c of w) { if (!n.kids.has(c)) { n.kids.set(c, { ch: c, end: false, kids: new Map() }); steps.push(`create node '${c}'`); } else steps.push(`reuse node '${c}'`); n = n.kids.get(c)!; }
    const was = n.end; n.end = true; steps.push(`mark '${w[w.length - 1]}' as the end of a word`);
    return ok(was ? `"${w}" was already stored` : `Inserted "${w}"`, steps);
  }
  private walk(s: string): { node: TrieNode | null; steps: string[] } {
    const steps: string[] = []; let n: TrieNode | null = this.root;
    for (const c of s) { n = n.kids.get(c) ?? null; if (!n) { steps.push(`no child '${c}': stop`); return { node: null, steps }; } steps.push(`follow '${c}'`); }
    return { node: n, steps };
  }
  search(w: string): OpResult<boolean> { const { node, steps } = this.walk(w); const f = !!node && node.end; if (node && !node.end) steps.push('the path exists but no word ends here'); return ok(f ? `"${w}" is a stored word` : `"${w}" is not a stored word`, steps, f); }
  startsWith(p: string): OpResult<boolean> { const { node, steps } = this.walk(p); return ok(node ? `Some stored word starts with "${p}"` : `No stored word starts with "${p}"`, steps, !!node); }
  words(prefix = ''): string[] {
    const { node } = this.walk(prefix); if (!node) return []; const out: string[] = [];
    const go = (n: TrieNode, acc: string) => { if (n.end) out.push(acc); for (const k of [...n.kids.keys()].sort()) go(n.kids.get(k)!, acc + k); };
    go(node, prefix); return out;
  }
  nodeCount(): number { let c = 0; const go = (n: TrieNode) => { c++; n.kids.forEach(go); }; go(this.root); return c - 1; }
}

// ============================== Graph ==============================
export class GraphLab {
  vertices: string[] = []; adj = new Map<string, string[]>();
  directed: boolean;
  constructor(directed = false) { this.directed = directed; }
  addVertex(v: string): OpResult { if (!v) return fail('Name the vertex'); if (this.adj.has(v)) return fail(`Vertex ${v} already exists`); this.vertices.push(v); this.adj.set(v, []); return ok(`Added vertex ${v}`, []); }
  addEdge(a: string, b: string): OpResult {
    for (const v of [a, b]) if (!this.adj.has(v)) return fail(`Unknown vertex ${v}; add it first`);
    if (a === b) return fail('Self-loops are not supported in this lab');
    if (this.adj.get(a)!.includes(b)) return fail(`Edge ${a}–${b} already exists`);
    this.adj.get(a)!.push(b); if (!this.directed) this.adj.get(b)!.push(a);
    return ok(`Added edge ${a} ${this.directed ? '→' : '—'} ${b}`, []);
  }
  edges(): [string, string][] { const out: [string, string][] = []; for (const [a, ns] of this.adj) for (const b of ns) if (this.directed || a < b) out.push([a, b]); return out; }
  /** Neighbours are visited in the order the edges were added. */
  bfs(start: string): OpResult<string[]> {
    if (!this.adj.has(start)) return fail(`Unknown vertex ${start}`);
    const steps: string[] = []; const seen = new Set([start]); const q = [start]; const order: string[] = [];
    steps.push(`enqueue ${start}; visited = {${start}}`);
    while (q.length) {
      const v = q.shift()!; order.push(v); steps.push(`dequeue ${v}`);
      for (const w of this.adj.get(v)!) { if (seen.has(w)) steps.push(`  ${w}: already visited`); else { seen.add(w); q.push(w); steps.push(`  ${w}: new, enqueue; queue = [${q.join(', ')}]`); } }
    }
    return ok(`BFS order: ${order.join(' → ')}`, steps, order);
  }
  dfs(start: string): OpResult<string[]> {
    if (!this.adj.has(start)) return fail(`Unknown vertex ${start}`);
    const steps: string[] = []; const seen = new Set<string>(); const order: string[] = [];
    const go = (v: string, depth: number) => {
      seen.add(v); order.push(v); steps.push(`${'  '.repeat(depth)}visit ${v}`);
      for (const w of this.adj.get(v)!) { if (seen.has(w)) steps.push(`${'  '.repeat(depth + 1)}${w}: already visited`); else go(w, depth + 1); }
      steps.push(`${'  '.repeat(depth)}backtrack from ${v}`);
    };
    go(start, 0); return ok(`DFS order: ${order.join(' → ')}`, steps, order);
  }
}

// ============================== Disjoint-set union ==============================
export class DSULab {
  parent: number[]; rank: number[]; byRank: boolean; compress: boolean;
  constructor(n = 8, byRank = true, compress = true) { this.byRank = byRank; this.compress = compress; this.parent = Array.from({ length: n }, (_, i) => i); this.rank = new Array(n).fill(0); }
  find(x: number, steps: string[] = []): number {
    if (x < 0 || x >= this.parent.length) throw new RangeError(`element ${x} out of range`);
    const path = [x]; let r = x; while (this.parent[r] !== r) { r = this.parent[r]!; path.push(r); }
    steps.push(`find(${x}): follow ${path.join(' → ')}  (root ${r}, ${path.length - 1} hop(s))`);
    if (this.compress && path.length > 2) { for (const p of path.slice(0, -1)) this.parent[p] = r; steps.push(`path compression: ${path.slice(0, -1).join(', ')} now point directly to ${r}`); }
    return r;
  }
  union(a: number, b: number): OpResult {
    if ([a, b].some((x) => !Number.isInteger(x) || x < 0 || x >= this.parent.length)) return fail(`Elements must be 0…${this.parent.length - 1}`);
    const steps: string[] = []; const ra = this.find(a, steps), rb = this.find(b, steps);
    if (ra === rb) return ok(`${a} and ${b} are already in the same set`, steps);
    if (this.byRank) {
      if (this.rank[ra]! < this.rank[rb]!) { this.parent[ra] = rb; steps.push(`union by rank: rank(${ra}) = ${this.rank[ra]} < rank(${rb}) = ${this.rank[rb]}: attach ${ra} under ${rb}`); }
      else if (this.rank[ra]! > this.rank[rb]!) { this.parent[rb] = ra; steps.push(`union by rank: attach ${rb} under ${ra}`); }
      else { this.parent[rb] = ra; this.rank[ra]!++; steps.push(`equal ranks: attach ${rb} under ${ra} and increase rank(${ra}) to ${this.rank[ra]}`); }
    } else { this.parent[rb] = ra; steps.push(`naive union: attach root ${rb} under root ${ra}`); }
    return ok(`Merged the sets of ${a} and ${b}`, steps);
  }
  connected(a: number, b: number): OpResult<boolean> { const steps: string[] = []; const c = this.find(a, steps) === this.find(b, steps); return ok(c ? `${a} and ${b} are connected` : `${a} and ${b} are not connected`, steps, c); }
  depth(x: number): number { let d = 0; while (this.parent[x] !== x) { x = this.parent[x]!; d++; } return d; }
  sets(): number[][] { const m = new Map<number, number[]>(); this.parent.forEach((_, i) => { let r = i; while (this.parent[r] !== r) r = this.parent[r]!; (m.get(r) ?? m.set(r, []).get(r)!).push(i); }); return [...m.values()]; }
}

// ============================== Segment tree (range sum) ==============================
export class SegmentTreeLab {
  n: number; t: number[]; a: number[];
  constructor(a: number[] = [2, 5, 1, 4, 9, 3, 7, 6]) { this.a = a; this.n = a.length; this.t = new Array(4 * Math.max(1, this.n)).fill(0); if (this.n) this.build(1, 0, this.n - 1); }
  private build(node: number, l: number, r: number): void { if (l === r) { this.t[node] = this.a[l]!; return; } const m = (l + r) >> 1; this.build(2 * node, l, m); this.build(2 * node + 1, m + 1, r); this.t[node] = this.t[2 * node]! + this.t[2 * node + 1]!; }
  query(ql: number, qr: number): OpResult<number> {
    if (!Number.isInteger(ql) || !Number.isInteger(qr) || ql < 0 || qr >= this.n || ql > qr) return fail(`Range must satisfy 0 ≤ l ≤ r ≤ ${this.n - 1}`);
    const steps: string[] = [];
    const go = (node: number, l: number, r: number): number => {
      if (qr < l || r < ql) { steps.push(`[${l}, ${r}] is outside the query: contributes 0`); return 0; }
      if (ql <= l && r <= qr) { steps.push(`[${l}, ${r}] is fully inside: use the stored sum ${this.t[node]}`); return this.t[node]!; }
      steps.push(`[${l}, ${r}] partly overlaps: split`); const m = (l + r) >> 1; return go(2 * node, l, m) + go(2 * node + 1, m + 1, r);
    };
    const v = go(1, 0, this.n - 1); return ok(`sum[${ql}..${qr}] = ${v}`, steps, v);
  }
  update(i: number, v: number): OpResult {
    if (!Number.isInteger(i) || i < 0 || i >= this.n) return fail(`Index must be 0…${this.n - 1}`);
    const steps: string[] = [];
    const go = (node: number, l: number, r: number): void => {
      if (l === r) { steps.push(`leaf [${l}]: ${this.t[node]} → ${v}`); this.t[node] = v; this.a[i] = v; return; }
      const m = (l + r) >> 1; if (i <= m) go(2 * node, l, m); else go(2 * node + 1, m + 1, r);
      this.t[node] = this.t[2 * node]! + this.t[2 * node + 1]!; steps.push(`recompute [${l}, ${r}] = ${this.t[node]}`);
    };
    go(1, 0, this.n - 1); return ok(`a[${i}] = ${v}`, steps);
  }
  /** Nodes for drawing: [lo, hi, sum, depth, index-in-level]. */
  nodes(): { l: number; r: number; sum: number; depth: number; id: number }[] {
    const out: { l: number; r: number; sum: number; depth: number; id: number }[] = [];
    const go = (node: number, l: number, r: number, d: number) => { out.push({ l, r, sum: this.t[node]!, depth: d, id: node }); if (l === r) return; const m = (l + r) >> 1; go(2 * node, l, m, d + 1); go(2 * node + 1, m + 1, r, d + 1); };
    if (this.n) go(1, 0, this.n - 1, 0); return out;
  }
}
