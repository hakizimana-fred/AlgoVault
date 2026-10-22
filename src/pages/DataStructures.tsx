import { useMemo, useReducer, useState, type ReactNode } from 'react';
import { ArrayLab, BSTLab, DSULab, GraphLab, HashMapLab, HeapLab, LinkedListLab, QueueLab, SegmentTreeLab, StackLab, TrieLab, type OpResult, type TNode, type TrieNode } from '../../shared/ds.ts';

// ---------- generic lab framework ----------
interface Field { name: string; placeholder: string; kind: 'num' | 'text' }
interface Op { label: string; fields: Field[]; run: (a: string[]) => OpResult }
interface LogEntry { title: string; res: OpResult }

const num = (s: string): number => (s.trim() === '' ? NaN : Number(s));

function OpForm({ op, onRun }: { op: Op; onRun: (op: Op, a: string[]) => void }) {
  const [vals, setVals] = useState<string[]>(op.fields.map(() => ''));
  return (
    <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); onRun(op, vals); }}>
      {op.fields.map((f, i) => <input key={f.name} className="input mono w-20" aria-label={`${op.label} ${f.name}`} placeholder={f.placeholder} inputMode={f.kind === 'num' ? 'numeric' : 'text'} value={vals[i]} onChange={(e) => setVals(vals.map((v, k) => (k === i ? e.target.value : v)))} />)}
      <button className="btn" type="submit">{op.label}</button>
    </form>
  );
}

function Lab({ ops, view, onReset, onChange }: { ops: Op[]; view: ReactNode; onReset: () => void; onChange: () => void }) {
  const [log, setLog] = useState<LogEntry[]>([]);
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const run = (op: Op, a: string[]) => {
    let res: OpResult;
    try { res = op.run(a); } catch (e) { res = { ok: false, message: (e as Error).message, steps: [] }; }
    setLog((l) => [{ title: `${op.label}(${a.filter((x) => x !== '').join(', ')})`, res }, ...l].slice(0, 30)); bump(); onChange();
  };
  const last = log[0];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">{ops.map((o) => <OpForm key={o.label} op={o} onRun={run} />)}<button className="btn" onClick={() => { onReset(); setLog([]); onChange(); }}>Reset</button></div>
      <div className="overflow-x-auto rounded border border-line bg-bg p-3" aria-label="Structure state">{view}</div>
      <section aria-live="polite" aria-label="What just happened">
        <h3 className="mb-1 font-semibold">What just happened</h3>
        {!last ? <p className="text-muted">Run an operation. Each step the structure takes is listed here.</p> : (
          <div className="space-y-1">
            <p className={last.res.ok ? 'text-ok' : 'text-bad'}><span className="mono">{last.title}</span> — {last.res.message}</p>
            {last.res.steps.length > 0 && <ol className="mono list-decimal space-y-0.5 pl-6 text-[12px]">{last.res.steps.slice(0, 60).map((s, i) => <li key={i}>{s}</li>)}{last.res.steps.length > 60 && <li>… {last.res.steps.length - 60} more steps</li>}</ol>}
          </div>
        )}
        {log.length > 1 && <details className="mt-2"><summary className="cursor-pointer text-muted">History ({log.length - 1} earlier)</summary><ul className="mono mt-1 text-[12px] text-muted">{log.slice(1).map((l, i) => <li key={i}><span className={l.res.ok ? '' : 'text-bad'}>{l.title}</span> — {l.res.message}</li>)}</ul></details>}
      </section>
    </div>
  );
}

// ---------- shared drawing ----------
interface DNode { x: number; y: number; label: string; sub?: string; hi?: boolean }
function TreeSvg({ nodes, edges, label }: { nodes: DNode[]; edges: [number, number][]; label: string }) {
  if (!nodes.length) return <p className="text-muted">Empty.</p>;
  const w = Math.max(...nodes.map((n) => n.x)) + 40, h = Math.max(...nodes.map((n) => n.y)) + 34;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: Math.max(w, 200), maxWidth: '100%', height: 'auto' }} role="img" aria-label={label}>
      {edges.map(([a, b], i) => <line key={i} x1={nodes[a]!.x} y1={nodes[a]!.y} x2={nodes[b]!.x} y2={nodes[b]!.y} stroke="var(--line)" strokeWidth="1.5" />)}
      {nodes.map((n, i) => <g key={i}><circle cx={n.x} cy={n.y} r={n.sub ? 17 : 15} fill="var(--panel2)" stroke={n.hi ? 'var(--accent)' : 'var(--muted)'} strokeWidth={n.hi ? 2.5 : 1.5} /><text x={n.x} y={n.y + (n.sub ? -1 : 4)} textAnchor="middle" fontSize="11" fill="var(--fg)">{n.label}</text>{n.sub && <text x={n.x} y={n.y + 11} textAnchor="middle" fontSize="8" fill="var(--muted)">{n.sub}</text>}</g>)}
    </svg>
  );
}

function bstLayout(root: TNode | null): { nodes: DNode[]; edges: [number, number][] } {
  const nodes: DNode[] = []; const edges: [number, number][] = []; let col = 0;
  const go = (n: TNode | null, d: number): number => {
    if (!n) return -1;
    const l = go(n.left, d + 1); const x = 28 + col++ * 36; const idx = nodes.push({ x, y: 24 + d * 52, label: String(n.val) }) - 1;
    const r = go(n.right, d + 1); if (l >= 0) edges.push([idx, l]); if (r >= 0) edges.push([idx, r]); return idx;
  };
  go(root, 0); return { nodes, edges };
}

const Cells = ({ values, marks = {} }: { values: (number | string | undefined)[]; marks?: Record<number, string> }) => (
  <div className="flex flex-wrap gap-y-2">{values.map((v, i) => <div key={i} className="flex flex-col items-center"><div className="mono min-w-10 border border-line px-2 py-1 text-center">{v ?? <span className="text-muted">·</span>}</div><div className="text-[10px] text-muted">{i}</div><div className="h-3 text-[10px] font-semibold text-accent">{marks[i]}</div></div>)}</div>
);

// ---------- the labs ----------
function ArrayLabView() {
  const [, tick] = useReducer((x: number) => x + 1, 0);
  const make = () => new ArrayLab(); const [lab, setLab] = useState(make);
  const ops: Op[] = [
    { label: 'read', fields: [{ name: 'i', placeholder: 'index', kind: 'num' }], run: (a) => lab.read(num(a[0]!)) },
    { label: 'update', fields: [{ name: 'i', placeholder: 'index', kind: 'num' }, { name: 'v', placeholder: 'value', kind: 'num' }], run: (a) => lab.update(num(a[0]!), num(a[1]!)) },
    { label: 'insert', fields: [{ name: 'i', placeholder: 'index', kind: 'num' }, { name: 'v', placeholder: 'value', kind: 'num' }], run: (a) => lab.insert(num(a[0]!), num(a[1]!)) },
    { label: 'delete', fields: [{ name: 'i', placeholder: 'index', kind: 'num' }], run: (a) => lab.delete(num(a[0]!)) },
    { label: 'search', fields: [{ name: 'v', placeholder: 'value', kind: 'num' }], run: (a) => lab.search(num(a[0]!)) },
  ];
  return <Lab onChange={tick} ops={ops} onReset={() => setLab(make())} view={<Cells values={lab.a} />} />;
}

function HashLabView() {
  const [, tick] = useReducer((x: number) => x + 1, 0);
  const make = () => new HashMapLab(8, true); const [lab, setLab] = useState(make); const [auto, setAuto] = useState(true);
  const ops: Op[] = [
    { label: 'put', fields: [{ name: 'key', placeholder: 'key', kind: 'text' }, { name: 'value', placeholder: 'value', kind: 'text' }], run: (a) => lab.put(a[0]!, a[1] ?? '') },
    { label: 'get', fields: [{ name: 'key', placeholder: 'key', kind: 'text' }], run: (a) => lab.get(a[0]!) },
    { label: 'delete', fields: [{ name: 'key', placeholder: 'key', kind: 'text' }], run: (a) => lab.delete(a[0]!) },
  ];
  return (
    <>
      <label className="mb-2 flex items-center gap-2"><input type="checkbox" checked={auto} onChange={(e) => { lab.autoResize = e.target.checked; setAuto(e.target.checked); }} />Resize when load factor &gt; 0.75 (turn off to pile up collisions)</label>
      <Lab onChange={tick} ops={ops} onReset={() => setLab(new HashMapLab(8, auto))} view={(
        <div className="space-y-1">
          <p className="text-muted">size {lab.size} · capacity {lab.capacity} · load factor {lab.loadFactor.toFixed(2)} · longest chain {lab.longestChain()}</p>
          {lab.buckets.map((b, i) => <div key={i} className="flex items-center gap-2"><span className="mono w-6 text-right text-muted">{i}</span>{b.length === 0 ? <span className="text-muted">—</span> : b.map(([k, v], j) => <span key={k} className="mono border border-line px-1.5">{j > 0 && <span className="text-muted">→ </span>}{k}: {v}</span>)}</div>)}
        </div>
      )} />
    </>
  );
}

function ListLabView() {
  const [, tick] = useReducer((x: number) => x + 1, 0);
  const make = () => new LinkedListLab(); const [lab, setLab] = useState(make);
  const ops: Op[] = [
    { label: 'insertHead', fields: [{ name: 'v', placeholder: 'value', kind: 'num' }], run: (a) => lab.insertHead(num(a[0]!)) },
    { label: 'insertTail', fields: [{ name: 'v', placeholder: 'value', kind: 'num' }], run: (a) => lab.insertTail(num(a[0]!)) },
    { label: 'insertAt', fields: [{ name: 'i', placeholder: 'index', kind: 'num' }, { name: 'v', placeholder: 'value', kind: 'num' }], run: (a) => lab.insertAt(num(a[0]!), num(a[1]!)) },
    { label: 'delete', fields: [{ name: 'v', placeholder: 'value', kind: 'num' }], run: (a) => lab.delete(num(a[0]!)) },
    { label: 'reverse', fields: [], run: () => lab.reverse() },
    { label: 'makeCycle', fields: [{ name: 'to', placeholder: 'to index', kind: 'num' }], run: (a) => lab.makeCycle(num(a[0]!)) },
    { label: 'breakCycle', fields: [], run: () => lab.breakCycle() },
    { label: 'detectCycle', fields: [], run: () => lab.detectCycle() },
  ];
  const ns = lab.nodes(); const cyc = lab.hasCycleStructure(); const tail = ns[ns.length - 1];
  const back = cyc && tail?.next ? ns.indexOf(tail.next) : -1;
  return <Lab onChange={tick} ops={ops} onReset={() => setLab(make())} view={(
    <div className="flex flex-wrap items-center gap-y-3"><span className="mr-1 text-muted">head</span>
      {ns.map((n, i) => <span key={n.id} className="flex items-center"><span className="mono flex border border-line"><span className="px-2 py-1">{n.val}</span><span className="border-l border-line px-1.5 py-1 text-muted">{i === ns.length - 1 ? (cyc ? `↩ ${back}` : '∅') : '•'}</span></span>{i < ns.length - 1 && <span className="px-1 text-muted">→</span>}</span>)}
      {ns.length === 0 && <span className="text-muted">empty (head = null)</span>}
      {cyc && <span className="ml-3 text-warn">cycle: the tail points back to index {back}</span>}
    </div>
  )} />;
}

function StackQueueView() {
  const [, tick] = useReducer((x: number) => x + 1, 0);
  const [s, setS] = useState(() => new StackLab()); const [q, setQ] = useState(() => new QueueLab(8));
  const sops: Op[] = [
    { label: 'push', fields: [{ name: 'v', placeholder: 'value', kind: 'num' }], run: (a) => s.push(num(a[0]!)) },
    { label: 'pop', fields: [], run: () => s.pop() }, { label: 'peek', fields: [], run: () => s.peek() },
  ];
  const qops: Op[] = [
    { label: 'enqueue', fields: [{ name: 'v', placeholder: 'value', kind: 'num' }], run: (a) => q.enqueue(num(a[0]!)) },
    { label: 'dequeue', fields: [], run: () => q.dequeue() }, { label: 'peek', fields: [], run: () => q.peek() },
  ];
  return (
    <div className="space-y-6">
      <div><h3 className="mb-1 font-semibold">Stack (last in, first out)</h3>
        <Lab onChange={tick} ops={sops} onReset={() => setS(new StackLab())} view={<div className="flex flex-col-reverse items-start gap-0.5">{s.a.length === 0 ? <span className="text-muted">empty</span> : s.a.map((v, i) => <div key={i} className="mono min-w-16 border border-line px-3 py-0.5 text-center">{v}{i === s.a.length - 1 && <span className="ml-2 text-accent">← top</span>}</div>)}</div>} /></div>
      <div><h3 className="mb-1 font-semibold">Queue (first in, first out), as a circular buffer of 8 slots</h3>
        <Lab onChange={tick} ops={qops} onReset={() => setQ(new QueueLab(8))} view={<div><Cells values={q.slots} marks={{ [q.headIndex]: q.size ? 'head' : '', ...(q.size < q.capacity ? { [q.tailIndex]: (q.tailIndex === q.headIndex && q.size ? 'head' : '') + ' tail' } : {}) }} /><p className="mt-1 text-muted">size {q.size} · logical order: [{q.items().join(', ')}]</p></div>} /></div>
    </div>
  );
}

function BstView() {
  const [, tick] = useReducer((x: number) => x + 1, 0);
  const make = () => new BSTLab(); const [t, setT] = useState(make);
  const trav = (k: 'inorder' | 'preorder' | 'postorder' | 'level'): Op => ({ label: k, fields: [], run: () => ({ ok: true, message: `${k}: [${t.traverse(k).join(', ')}]`, steps: [] }) });
  const ops: Op[] = [
    { label: 'insert', fields: [{ name: 'v', placeholder: 'value', kind: 'num' }], run: (a) => t.insert(num(a[0]!)) },
    { label: 'search', fields: [{ name: 'v', placeholder: 'value', kind: 'num' }], run: (a) => t.search(num(a[0]!)) },
    { label: 'delete', fields: [{ name: 'v', placeholder: 'value', kind: 'num' }], run: (a) => t.delete(num(a[0]!)) },
    trav('inorder'), trav('preorder'), trav('postorder'), trav('level'),
  ];
  const { nodes, edges } = bstLayout(t.root);
  return <Lab onChange={tick} ops={ops} onReset={() => setT(make())} view={<div><TreeSvg nodes={nodes} edges={edges} label="Binary search tree" /><p className="mt-1 text-muted">{t.size()} nodes · height {t.height()} · {t.isBalanced() ? 'balanced (every node’s subtree heights differ by ≤ 1)' : <span className="text-warn">not balanced: operations drift toward O(n)</span>}</p></div>} />;
}

function HeapView() {
  const [, tick] = useReducer((x: number) => x + 1, 0);
  const [kind, setKind] = useState<'min' | 'max'>('min'); const [h, setH] = useState(() => new HeapLab('min', [5, 3, 8, 1, 9, 2]));
  const ops: Op[] = [
    { label: 'insert', fields: [{ name: 'v', placeholder: 'value', kind: 'num' }], run: (a) => h.insert(num(a[0]!)) },
    { label: 'extract', fields: [], run: () => h.extract() }, { label: 'peek', fields: [], run: () => h.peek() },
  ];
  const nodes: DNode[] = h.a.map((v, i) => { const d = Math.floor(Math.log2(i + 1)); const pos = i + 1 - 2 ** d; const width = 2 ** d; const total = Math.max(1, 2 ** Math.floor(Math.log2(h.a.length))); return { x: 30 + ((pos + 0.5) / width) * Math.max(total, 1) * 56, y: 24 + d * 50, label: String(v), hi: i === 0 }; });
  const edges: [number, number][] = h.a.map((_, i) => [(i - 1) >> 1, i] as [number, number]).filter(([, i]) => i > 0);
  return (
    <>
      <label className="mb-2 flex items-center gap-2 text-muted">Kind<select className="input" value={kind} onChange={(e) => { const k = e.target.value as 'min' | 'max'; setKind(k); setH(new HeapLab(k, [5, 3, 8, 1, 9, 2])); }}><option value="min">min-heap</option><option value="max">max-heap</option></select></label>
      <Lab onChange={tick} ops={ops} onReset={() => setH(new HeapLab(kind, [5, 3, 8, 1, 9, 2]))} view={<div className="space-y-2"><TreeSvg nodes={nodes} edges={edges} label="Heap as a tree" /><div><div className="text-[11px] uppercase tracking-wide text-muted">Stored as an array (children of i are 2i+1 and 2i+2)</div><Cells values={h.a} /></div></div>} />
    </>
  );
}

function TrieView() {
  const [, tick] = useReducer((x: number) => x + 1, 0);
  const make = () => { const t = new TrieLab(); ['car', 'card', 'cat', 'dog'].forEach((w) => t.insert(w)); return t; }; const [t, setT] = useState(make);
  const ops: Op[] = [
    { label: 'insert', fields: [{ name: 'w', placeholder: 'word', kind: 'text' }], run: (a) => t.insert(a[0]!) },
    { label: 'search', fields: [{ name: 'w', placeholder: 'word', kind: 'text' }], run: (a) => t.search(a[0]!) },
    { label: 'startsWith', fields: [{ name: 'p', placeholder: 'prefix', kind: 'text' }], run: (a) => t.startsWith(a[0]!) },
    { label: 'wordsWith', fields: [{ name: 'p', placeholder: 'prefix', kind: 'text' }], run: (a) => ({ ok: true, message: `[${t.words(a[0] ?? '').join(', ')}]`, steps: [] }) },
  ];
  const draw = (n: TrieNode, depth: number): ReactNode => <ul style={{ marginLeft: depth ? 16 : 0 }}>{[...n.kids.keys()].sort().map((k) => { const c = n.kids.get(k)!; return <li key={k}><span className="mono"><span className="text-muted">└ </span>{k}{c.end && <span className="ml-1 text-ok" title="a word ends here">●</span>}</span>{draw(c, depth + 1)}</li>; })}</ul>;
  return <Lab onChange={tick} ops={ops} onReset={() => setT(make())} view={<div><p className="mb-1 text-muted">{t.nodeCount()} nodes · ● marks the end of a stored word</p>{draw(t.root, 0)}</div>} />;
}

function GraphView() {
  const [, tick] = useReducer((x: number) => x + 1, 0);
  const make = () => { const g = new GraphLab(false); 'ABCDEF'.split('').forEach((v) => g.addVertex(v)); [['A', 'B'], ['A', 'C'], ['B', 'D'], ['C', 'D'], ['D', 'E']].forEach(([a, b]) => g.addEdge(a!, b!)); return g; };
  const [g, setG] = useState(make); const [order, setOrder] = useState<string[]>([]);
  const trav = (name: 'bfs' | 'dfs'): Op => ({ label: name.toUpperCase(), fields: [{ name: 'from', placeholder: 'start', kind: 'text' }], run: (a) => { const r = g[name](a[0]!); setOrder(r.value ?? []); return r; } });
  const ops: Op[] = [
    { label: 'addVertex', fields: [{ name: 'v', placeholder: 'name', kind: 'text' }], run: (a) => g.addVertex(a[0]!) },
    { label: 'addEdge', fields: [{ name: 'a', placeholder: 'from', kind: 'text' }, { name: 'b', placeholder: 'to', kind: 'text' }], run: (a) => g.addEdge(a[0]!, a[1]!) },
    trav('bfs'), trav('dfs'),
  ];
  const n = g.vertices.length; const pos = new Map(g.vertices.map((v, i) => [v, { x: 150 + 110 * Math.cos((2 * Math.PI * i) / Math.max(n, 1) - Math.PI / 2), y: 130 + 100 * Math.sin((2 * Math.PI * i) / Math.max(n, 1) - Math.PI / 2) }]));
  return (
    <>
      <label className="mb-2 flex items-center gap-2"><input type="checkbox" checked={g.directed} onChange={(e) => { setG(Object.assign(new GraphLab(e.target.checked), { vertices: [], adj: new Map() })); setOrder([]); }} />Directed graph (changing this clears the graph)</label>
      <Lab onChange={tick} ops={ops} onReset={() => { setG(make()); setOrder([]); }} view={(
        <div className="flex flex-wrap gap-4">
          <svg viewBox="0 0 300 260" width="300" role="img" aria-label="Graph">
            <defs><marker id="arr" viewBox="0 0 10 10" refX="22" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--muted)" /></marker></defs>
            {g.edges().map(([a, b], i) => <line key={i} x1={pos.get(a)!.x} y1={pos.get(a)!.y} x2={pos.get(b)!.x} y2={pos.get(b)!.y} stroke="var(--muted)" strokeWidth="1.5" markerEnd={g.directed ? 'url(#arr)' : undefined} />)}
            {g.vertices.map((v) => { const k = order.indexOf(v); return <g key={v}><circle cx={pos.get(v)!.x} cy={pos.get(v)!.y} r="16" fill="var(--panel2)" stroke={k >= 0 ? 'var(--accent)' : 'var(--muted)'} strokeWidth={k >= 0 ? 2.5 : 1.5} /><text x={pos.get(v)!.x} y={pos.get(v)!.y + 4} textAnchor="middle" fontSize="12" fill="var(--fg)">{v}</text>{k >= 0 && <text x={pos.get(v)!.x + 14} y={pos.get(v)!.y - 14} fontSize="10" fill="var(--accent)">{k + 1}</text>}</g>; })}
          </svg>
          <div><div className="text-[11px] uppercase tracking-wide text-muted">Adjacency list</div><ul className="mono text-[12px]">{g.vertices.map((v) => <li key={v}>{v}: [{g.adj.get(v)!.join(', ')}]</li>)}</ul>{order.length > 0 && <p className="mt-2">Last visit order: <span className="mono">{order.join(' → ')}</span> <span className="text-muted">(numbers on the drawing)</span></p>}</div>
        </div>
      )} />
    </>
  );
}

function DsuView() {
  const [, tick] = useReducer((x: number) => x + 1, 0);
  const [byRank, setByRank] = useState(true); const [compress, setCompress] = useState(true);
  const [d, setD] = useState(() => new DSULab(8, true, true));
  const reset = (r = byRank, c = compress) => setD(new DSULab(8, r, c));
  const ops: Op[] = [
    { label: 'union', fields: [{ name: 'a', placeholder: 'a', kind: 'num' }, { name: 'b', placeholder: 'b', kind: 'num' }], run: (a) => d.union(num(a[0]!), num(a[1]!)) },
    { label: 'find', fields: [{ name: 'x', placeholder: 'x', kind: 'num' }], run: (a) => { const steps: string[] = []; const r = d.find(num(a[0]!), steps); return { ok: true, message: `root of ${a[0]} is ${r}`, steps }; } },
    { label: 'connected', fields: [{ name: 'a', placeholder: 'a', kind: 'num' }, { name: 'b', placeholder: 'b', kind: 'num' }], run: (a) => d.connected(num(a[0]!), num(a[1]!)) },
  ];
  const children = (p: number) => d.parent.map((x, i) => (x === p && i !== p ? i : -1)).filter((i) => i >= 0);
  const draw = (n: number): ReactNode => <li key={n}><span className="mono">{n}</span>{children(n).length > 0 && <ul className="ml-4 border-l border-line pl-2">{children(n).map(draw)}</ul>}</li>;
  const roots = d.parent.map((p, i) => (p === i ? i : -1)).filter((i) => i >= 0);
  return (
    <>
      <div className="mb-2 flex flex-wrap gap-4">
        <label className="flex items-center gap-2"><input type="checkbox" checked={byRank} onChange={(e) => { setByRank(e.target.checked); reset(e.target.checked, compress); }} />Union by rank</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={compress} onChange={(e) => { setCompress(e.target.checked); reset(byRank, e.target.checked); }} />Path compression</label>
        <span className="text-muted">(changing an option resets the structure; try chaining union(1,0) union(2,1) union(3,2)… with both off, then with both on)</span>
      </div>
      <Lab onChange={tick} ops={ops} onReset={() => reset()} view={(
        <div className="space-y-2">
          <div><div className="text-[11px] uppercase tracking-wide text-muted">parent[] (a root is its own parent)</div><Cells values={d.parent} /></div>
          <div><div className="text-[11px] uppercase tracking-wide text-muted">Sets as trees · {roots.length} set(s) · deepest element at depth {Math.max(...d.parent.map((_, i) => d.depth(i)))}</div><ul className="flex flex-wrap gap-6">{roots.map(draw)}</ul></div>
        </div>
      )} />
    </>
  );
}

function SegView() {
  const [, tick] = useReducer((x: number) => x + 1, 0);
  const make = () => new SegmentTreeLab(); const [t, setT] = useState(make);
  const ops: Op[] = [
    { label: 'query', fields: [{ name: 'l', placeholder: 'l', kind: 'num' }, { name: 'r', placeholder: 'r', kind: 'num' }], run: (a) => t.query(num(a[0]!), num(a[1]!)) },
    { label: 'update', fields: [{ name: 'i', placeholder: 'index', kind: 'num' }, { name: 'v', placeholder: 'value', kind: 'num' }], run: (a) => t.update(num(a[0]!), num(a[1]!)) },
  ];
  const ns = t.nodes(); const maxDepth = Math.max(0, ...ns.map((n) => n.depth));
  const dn: DNode[] = ns.map((n) => ({ x: 20 + ((n.l + n.r) / 2) * 62 + 20, y: 24 + n.depth * 54, label: String(n.sum), sub: n.l === n.r ? `[${n.l}]` : `${n.l}–${n.r}` }));
  const idx = new Map(ns.map((n, i) => [n.id, i])); const edges: [number, number][] = ns.filter((n) => n.id > 1).map((n) => [idx.get(n.id >> 1)!, idx.get(n.id)!]);
  void maxDepth;
  return <Lab onChange={tick} ops={ops} onReset={() => setT(make())} view={<div className="space-y-2"><div><div className="text-[11px] uppercase tracking-wide text-muted">Array</div><Cells values={t.a} /></div><TreeSvg nodes={dn} edges={edges} label="Segment tree of range sums" /></div>} />;
}

// ---------- catalogue ----------
interface Meta {
  id: string; name: string; view: () => ReactNode; blurb: string; costs: [string, string][]; simplification: string; problems: [number, string][];
}
const META: Meta[] = [
  { id: 'array', name: 'Arrays', view: ArrayLabView, blurb: 'A contiguous block of slots addressed by index. Reading is instant because the address is computed; inserting or deleting in the middle moves everything after it.', costs: [['read / update by index', 'O(1)'], ['insert / delete at index i', 'O(n − i) shifts'], ['search (unsorted)', 'O(n)']], simplification: 'A real JavaScript array is a dynamic array with engine-specific storage modes; the shifting shown is the logical cost.', problems: [[26, 'Remove Duplicates from Sorted Array'], [27, 'Remove Element'], [283, 'Move Zeroes']] },
  { id: 'hash', name: 'Hash maps', view: HashLabView, blurb: 'A hash function turns a key into a bucket number. Different keys can land in the same bucket (a collision); here collisions are chained. Resizing keeps chains short.', costs: [['put / get / delete', 'O(1) average, O(n) worst case (all keys in one bucket)'], ['resize', 'O(n), but rare: amortized O(1) per put']], simplification: 'Uses a simple djb2 string hash and separate chaining with string keys. JavaScript’s Map is implemented differently (ordered, engine-internal hashing).', problems: [[1, 'Two Sum'], [217, 'Contains Duplicate'], [49, 'Group Anagrams'], [146, 'LRU Cache']] },
  { id: 'list', name: 'Linked lists', view: ListLabView, blurb: 'Nodes joined by next pointers. Inserting at a known node is O(1) pointer surgery, but reaching index i means walking i nodes. Fast and slow pointers detect cycles.', costs: [['insert / delete at head', 'O(1)'], ['find / insert at index', 'O(n)'], ['reverse in place', 'O(n) time, O(1) space'], ['cycle detection (Floyd)', 'O(n) time, O(1) space']], simplification: 'Singly linked, no tail pointer (so appending walks the list). The cycle controls exist to let you observe Floyd’s algorithm.', problems: [[206, 'Reverse Linked List'], [141, 'Linked List Cycle'], [21, 'Merge Two Sorted Lists'], [19, 'Remove Nth Node From End of List']] },
  { id: 'stackqueue', name: 'Stacks & queues', view: StackQueueView, blurb: 'A stack gives back the most recent item (LIFO); a queue gives back the oldest (FIFO). The queue here is a fixed circular buffer so you can see head and tail wrap around.', costs: [['push / pop / peek', 'O(1)'], ['enqueue / dequeue / peek', 'O(1)']], simplification: 'The queue has fixed capacity 8 and does not grow. In JavaScript, array.shift() is not a good O(1) dequeue for large arrays.', problems: [[20, 'Valid Parentheses'], [155, 'Min Stack'], [232, 'Implement Queue using Stacks'], [225, 'Implement Stack using Queues']] },
  { id: 'bst', name: 'Binary search trees', view: BstView, blurb: 'Left subtree < node < right subtree, so each comparison discards a whole subtree. Insert ascending numbers and watch it degenerate into a list.', costs: [['search / insert / delete', 'O(h): O(log n) if balanced, O(n) if skewed'], ['in-order traversal', 'O(n), visits keys in sorted order']], simplification: 'No self-balancing (AVL/red-black trees add rotations), and duplicates are rejected. The balance indicator uses the AVL height rule.', problems: [[98, 'Validate Binary Search Tree'], [230, 'Kth Smallest Element in a BST'], [450, 'Delete Node in a BST'], [102, 'Binary Tree Level Order Traversal']] },
  { id: 'heap', name: 'Heaps', view: HeapView, blurb: 'A complete binary tree stored in an array where every parent is ≤ (min-heap) or ≥ (max-heap) its children. The root is always the extreme element.', costs: [['peek', 'O(1)'], ['insert / extract', 'O(log n) (sift up / down)'], ['build from n items', 'O(n)']], simplification: 'Insertion builds the heap one item at a time (O(n log n)); the O(n) bottom-up build is not shown.', problems: [[215, 'Kth Largest Element in an Array'], [703, 'Kth Largest Element in a Stream'], [295, 'Find Median from Data Stream'], [347, 'Top K Frequent Elements']] },
  { id: 'trie', name: 'Tries', view: TrieView, blurb: 'A tree where each edge is a letter and each path from the root spells a prefix. Words that share a prefix share nodes.', costs: [['insert / search / startsWith', 'O(L) for a word of length L, independent of how many words are stored'], ['space', 'O(total letters) in the worst case']], simplification: 'Lowercase a–z only; children are kept in a Map rather than a fixed 26-slot array.', problems: [[208, 'Implement Trie (Prefix Tree)'], [211, 'Design Add and Search Words Data Structure'], [212, 'Word Search II']] },
  { id: 'graph', name: 'Graphs', view: GraphView, blurb: 'Vertices joined by edges, stored as an adjacency list. BFS explores by distance using a queue; DFS goes deep first and backtracks. The numbers on the drawing show the visit order.', costs: [['add vertex / edge', 'O(1)'], ['BFS / DFS', 'O(V + E)'], ['space (adjacency list)', 'O(V + E)']], simplification: 'Unweighted, no self-loops or parallel edges. Neighbours are visited in the order the edges were added, so a different insertion order gives a different (equally valid) traversal.', problems: [[133, 'Clone Graph'], [200, 'Number of Islands'], [323, 'Number of Connected Components in an Undirected Graph'], [261, 'Graph Valid Tree']] },
  { id: 'dsu', name: 'Disjoint-set union', view: DsuView, blurb: 'Tracks which elements are in the same group. find follows parent pointers to a root; union joins two roots. Two optimizations keep the trees almost flat.', costs: [['find / union with both optimizations', 'O(α(n)) amortized — effectively constant'], ['neither optimization', 'O(n) per operation in the worst case']], simplification: 'Union by rank (not size). α(n) is the inverse Ackermann function, at most 4 for any practical n.', problems: [[684, 'Redundant Connection'], [323, 'Number of Connected Components in an Undirected Graph'], [261, 'Graph Valid Tree'], [128, 'Longest Consecutive Sequence']] },
  { id: 'segment', name: 'Segment trees', view: SegView, blurb: 'Each node stores the sum of a range of the array, so a range query combines O(log n) stored sums instead of adding every element, and an update fixes only the path to one leaf.', costs: [['build', 'O(n)'], ['range query / point update', 'O(log n)'], ['space', 'O(n)']], simplification: 'Range sum only, point updates only (no lazy propagation), recursive implementation with array-backed nodes.', problems: [] },
];

export function DataStructures() {
  const [sel, setSel] = useState('array');
  const m = useMemo(() => META.find((x) => x.id === sel)!, [sel]);
  const View = m.view;
  return (
    <div className="flex h-full flex-col md:flex-row">
      <nav aria-label="Data structures" className="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-panel p-2 md:w-48 md:flex-col md:border-b-0 md:border-r">
        <h1 className="hidden px-2 pb-1 text-base font-semibold md:block">Data Structures</h1>
        {META.map((x) => <button key={x.id} className={`px-2 py-1 text-left hover:bg-panel2 ${sel === x.id ? 'bg-sel' : 'text-muted'}`} aria-current={sel === x.id ? 'true' : undefined} onClick={() => setSel(x.id)}>{x.name}</button>)}
      </nav>
      <div className="min-h-0 min-w-0 flex-1 space-y-3 overflow-auto p-4" key={m.id}>
        <h2 className="text-base font-semibold">{m.name}</h2>
        <p className="max-w-3xl">{m.blurb}</p>
        <View />
        <div className="grid max-w-4xl gap-3 md:grid-cols-2">
          <section><h3 className="mb-1 font-semibold">Complexity</h3><table className="w-full border-collapse text-[13px]"><tbody>{m.costs.map(([a, b]) => <tr key={a}><td className="border-b border-line py-1 pr-3">{a}</td><td className="mono border-b border-line">{b}</td></tr>)}</tbody></table></section>
          <section><h3 className="mb-1 font-semibold">How this lab simplifies reality</h3><p className="text-muted">{m.simplification}</p>
            <h3 className="mb-1 mt-3 font-semibold">Practice</h3>
            {m.problems.length ? <ul className="list-disc pl-5">{m.problems.map(([id, t]) => <li key={id}><a className="text-accent underline" href={`#/problem/${id}`}>{id}. {t}</a></li>)}</ul> : <p className="text-muted">No catalog problem maps directly onto this structure. Implement it yourself: write <span className="mono">build</span>, <span className="mono">query(l, r)</span> and <span className="mono">update(i, v)</span> in a scratch problem, and compare against this lab.</p>}
            <p className="mt-1 text-[11px] text-muted">Implementing the structure from scratch: the design problems above (e.g. LRU Cache, Implement Trie, Min Stack) ask you to build one with tests.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
