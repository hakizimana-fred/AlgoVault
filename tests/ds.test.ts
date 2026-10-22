import { describe, expect, it } from 'vitest';
import { ArrayLab, BSTLab, DSULab, GraphLab, HashMapLab, HeapLab, LinkedListLab, QueueLab, SegmentTreeLab, StackLab, TrieLab, hashString } from '../shared/ds.ts';

function rng(seed: number) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
const ri = (r: () => number, n: number) => Math.floor(r() * n);

describe('ArrayLab matches a plain array under random operations', () => {
  it('insert/delete/update/search', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = rng(seed); const lab = new ArrayLab([]); const ref: number[] = [];
      for (let k = 0; k < 200; k++) {
        const op = ri(r, 4);
        if (op === 0) { const i = ri(r, ref.length + 1), v = ri(r, 50); lab.insert(i, v); ref.splice(i, 0, v); }
        else if (op === 1 && ref.length) { const i = ri(r, ref.length); lab.delete(i); ref.splice(i, 1); }
        else if (op === 2 && ref.length) { const i = ri(r, ref.length), v = ri(r, 50); lab.update(i, v); ref[i] = v; }
        else { const v = ri(r, 50); expect(lab.search(v).value).toBe(ref.indexOf(v)); }
        expect(lab.a).toEqual(ref);
      }
    }
  });
  it('reports shifts and rejects bad indices without changing state', () => {
    const lab = new ArrayLab([1, 2, 3]);
    expect(lab.insert(0, 9).message).toContain('shifted 3');
    expect(lab.delete(10).ok).toBe(false); expect(lab.read(-1).ok).toBe(false); expect(lab.a).toEqual([9, 1, 2, 3]);
  });
});

describe('HashMapLab', () => {
  it('agrees with Map under random put/get/delete, with and without resizing', () => {
    for (const auto of [true, false]) for (let seed = 1; seed <= 10; seed++) {
      const r = rng(seed); const lab = new HashMapLab(4, auto); const ref = new Map<string, string>();
      for (let k = 0; k < 300; k++) {
        const key = 'k' + ri(r, 40), op = ri(r, 3);
        if (op === 0) { const v = String(ri(r, 99)); lab.put(key, v); ref.set(key, v); }
        else if (op === 1) { lab.delete(key); ref.delete(key); }
        else expect(lab.get(key).value).toBe(ref.get(key));
        expect(lab.size).toBe(ref.size);
      }
      if (auto) expect(lab.loadFactor).toBeLessThanOrEqual(0.75 + 1e-9);
    }
  });
  it('makes collisions visible', () => {
    const lab = new HashMapLab(2, false); for (const k of ['a', 'b', 'c', 'd', 'e']) lab.put(k, '1');
    expect(lab.longestChain()).toBeGreaterThanOrEqual(3);
    expect(lab.put('f', '1').steps.join(' ')).toContain('collision');
    expect(hashString('abc')).toBe(hashString('abc'));
  });
});

describe('LinkedListLab', () => {
  it('matches an array model for insert/delete/reverse', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = rng(seed); const lab = new LinkedListLab([]); let ref: number[] = [];
      for (let k = 0; k < 120; k++) {
        const op = ri(r, 5);
        if (op === 0) { const v = ri(r, 20); lab.insertHead(v); ref.unshift(v); }
        else if (op === 1) { const v = ri(r, 20); lab.insertTail(v); ref.push(v); }
        else if (op === 2) { const i = ri(r, ref.length + 1), v = ri(r, 20); lab.insertAt(i, v); ref.splice(i, 0, v); }
        else if (op === 3) { const v = ri(r, 20); lab.delete(v); const j = ref.indexOf(v); if (j >= 0) ref.splice(j, 1); }
        else { lab.reverse(); ref = ref.reverse(); }
        expect(lab.nodes().map((n) => n.val)).toEqual(ref);
      }
    }
  });
  it("Floyd's algorithm finds exactly the lists that have cycles", () => {
    for (let n = 1; n <= 12; n++) for (let to = 0; to < n; to++) {
      const lab = new LinkedListLab(Array.from({ length: n }, (_, i) => i)); expect(lab.detectCycle().value).toBe(false);
      lab.makeCycle(to); expect(lab.hasCycleStructure()).toBe(true); expect(lab.detectCycle().value).toBe(true);
      lab.breakCycle(); expect(lab.detectCycle().value).toBe(false);
    }
  });
  it('refuses to loop forever on a cyclic list', () => {
    const lab = new LinkedListLab([1, 2, 3]); lab.makeCycle(0);
    expect(lab.reverse().ok).toBe(false); expect(lab.insertTail(9).ok).toBe(false); expect(lab.nodes().length).toBe(3);
  });
});

describe('Stack and queue', () => {
  it('stack is LIFO', () => { const s = new StackLab(); [1, 2, 3].forEach((v) => s.push(v)); expect([s.pop().value, s.pop().value, s.pop().value]).toEqual([3, 2, 1]); expect(s.pop().ok).toBe(false); });
  it('circular queue is FIFO, wraps around, and reports full/empty', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = rng(seed); const q = new QueueLab(5); const ref: number[] = [];
      for (let k = 0; k < 200; k++) {
        if (ri(r, 2)) { const v = ri(r, 99); const res = q.enqueue(v); if (ref.length < 5) { expect(res.ok).toBe(true); ref.push(v); } else expect(res.ok).toBe(false); }
        else { const res = q.dequeue(); if (ref.length) { expect(res.value).toBe(ref.shift()); } else expect(res.ok).toBe(false); }
        expect(q.items()).toEqual(ref);
      }
    }
  });
});

describe('BSTLab', () => {
  it('stays a valid BST and matches a set under random insert/delete', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const r = rng(seed); const t = new BSTLab([]); const ref = new Set<number>();
      for (let k = 0; k < 150; k++) {
        const v = ri(r, 60);
        if (ri(r, 3) === 0) { t.delete(v); ref.delete(v); } else { t.insert(v); ref.add(v); }
        expect(t.traverse('inorder')).toEqual([...ref].sort((a, b) => a - b));
        expect(t.search(v).value).toBe(ref.has(v));
      }
      expect(t.traverse('level').length).toBe(ref.size);
    }
  });
  it('traversals, height and balance', () => {
    const t = new BSTLab();
    expect(t.traverse('preorder')).toEqual([50, 30, 20, 40, 70, 60, 80]);
    expect(t.traverse('postorder')).toEqual([20, 40, 30, 60, 80, 70, 50]);
    expect(t.traverse('level')).toEqual([50, 30, 70, 20, 40, 60, 80]);
    expect(t.height()).toBe(3); expect(t.isBalanced()).toBe(true);
    const chain = new BSTLab([1, 2, 3, 4, 5]); expect(chain.height()).toBe(5); expect(chain.isBalanced()).toBe(false);
  });
  it('explains the three deletion cases', () => {
    const t = new BSTLab(); expect(t.delete(20).steps.join()).toContain('leaf');
    expect(t.delete(30).steps.join()).toContain('only a right child');
    expect(t.delete(50).steps.join()).toContain('two children');
  });
});

describe('HeapLab', () => {
  it('extracts in sorted order and keeps the heap property after every operation', () => {
    for (const kind of ['min', 'max'] as const) for (let seed = 1; seed <= 20; seed++) {
      const r = rng(seed); const h = new HeapLab(kind); const ref: number[] = [];
      for (let k = 0; k < 150; k++) {
        if (ri(r, 3) < 2) { const v = ri(r, 100); h.insert(v); ref.push(v); }
        else if (ref.length) { ref.sort((a, b) => (kind === 'min' ? a - b : b - a)); expect(h.extract().value).toBe(ref.shift()); }
        expect(h.valid()).toBe(true);
      }
    }
  });
});

describe('TrieLab', () => {
  it('agrees with a set of words for search and prefix queries', () => {
    const words = ['car', 'card', 'care', 'cat', 'dog', 'do', 'dot'];
    const t = new TrieLab(); words.forEach((w) => t.insert(w));
    for (const q of ['car', 'ca', 'do', 'dig', 'cards', '']) expect(t.search(q).value).toBe(words.includes(q));
    for (const p of ['ca', 'car', 'd', 'x', 'dot', 'dots']) expect(t.startsWith(p).value).toBe(words.some((w) => w.startsWith(p)));
    expect(t.words('car')).toEqual(['car', 'card', 'care']);
    expect(t.insert('Bad').ok).toBe(false);
    expect(t.nodeCount()).toBe(10); // c,a,r,d,e,t + d,o,g,t
  });
});

describe('GraphLab', () => {
  const build = (directed = false) => { const g = new GraphLab(directed); 'ABCDEF'.split('').forEach((v) => g.addVertex(v)); [['A', 'B'], ['A', 'C'], ['B', 'D'], ['C', 'D'], ['D', 'E']].forEach(([a, b]) => g.addEdge(a!, b!)); return g; };
  it('BFS visits vertices in non-decreasing distance; DFS visits exactly the reachable set', () => {
    const g = build();
    expect(g.bfs('A').value).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(g.dfs('A').value).toEqual(['A', 'B', 'D', 'C', 'E']);
    expect([...g.dfs('A').value!].sort()).toEqual([...g.bfs('A').value!].sort());
    expect(g.bfs('F').value).toEqual(['F']);
  });
  it('validates input', () => { const g = build(); expect(g.addEdge('A', 'Z').ok).toBe(false); expect(g.addEdge('A', 'B').ok).toBe(false); expect(g.addVertex('A').ok).toBe(false); expect(g.bfs('Z').ok).toBe(false); });
  it('directed edges are one-way', () => { const g = build(true); expect(g.bfs('E').value).toEqual(['E']); expect(g.bfs('A').value).toContain('E'); });
});

describe('DSULab', () => {
  it('connectivity matches a naive labelling for every combination of optimisations', () => {
    for (const byRank of [true, false]) for (const compress of [true, false]) for (let seed = 1; seed <= 15; seed++) {
      const r = rng(seed); const n = 30; const d = new DSULab(n, byRank, compress); const label = Array.from({ length: n }, (_, i) => i);
      for (let k = 0; k < 60; k++) {
        const a = ri(r, n), b = ri(r, n); d.union(a, b); const la = label[a]!, lb = label[b]!; for (let i = 0; i < n; i++) if (label[i] === lb) label[i] = la;
        const x = ri(r, n), y = ri(r, n); expect(d.connected(x, y).value).toBe(label[x] === label[y]);
      }
    }
  });
  it('path compression flattens trees; union by rank keeps them shallow', () => {
    const naive = new DSULab(64, false, false); for (let i = 1; i < 64; i++) naive.union(i, i - 1);
    const ranked = new DSULab(64, true, false); for (let i = 1; i < 64; i++) ranked.union(i, i - 1);
    const depth = (d: DSULab) => Math.max(...d.parent.map((_, i) => d.depth(i)));
    expect(depth(naive)).toBeGreaterThan(30); expect(depth(ranked)).toBeLessThanOrEqual(Math.log2(64));
    naive.compress = true; const deep = [...naive.parent.keys()].reduce((a, b) => (naive.depth(b) > naive.depth(a) ? b : a)); naive.find(deep);
    expect(naive.depth(deep)).toBeLessThanOrEqual(1);
  });
});

describe('SegmentTreeLab', () => {
  it('range sums match prefix sums under random queries and updates', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = rng(seed); const n = 1 + ri(r, 20); const a = Array.from({ length: n }, () => ri(r, 50)); const t = new SegmentTreeLab([...a]);
      for (let k = 0; k < 100; k++) {
        if (ri(r, 2)) { const i = ri(r, n), v = ri(r, 50); t.update(i, v); a[i] = v; }
        const l = ri(r, n), rr = l + ri(r, n - l);
        expect(t.query(l, rr).value).toBe(a.slice(l, rr + 1).reduce((x, y) => x + y, 0));
      }
    }
  });
  it('queries touch O(log n) nodes and reject bad ranges', () => {
    const t = new SegmentTreeLab(Array.from({ length: 1024 }, (_, i) => i)); expect(t.query(3, 900).steps.length).toBeLessThan(80);
    expect(t.query(5, 2).ok).toBe(false); expect(t.update(5000, 1).ok).toBe(false);
  });
});
