import { useEffect, useMemo, useRef, useState } from 'react';
import { DP_PROBLEMS, show, type DpProblem } from '../../shared/dp.ts';
import { buildCallTree, snapText, stackAt, type CallTree } from '../../shared/calltree.ts';
import type { Snap, TraceResult } from '../../shared/trace.ts';
import { call } from '../lib/api.ts';

type Tab = 'recursion' | 'dp' | 'memo';

// ---------------------------------------------------------------- recursion
interface Example { id: string; name: string; code: string; args: string; fn: string; note: string }
const EXAMPLES: Example[] = [
  { id: 'fact', name: 'Factorial', fn: 'solve', args: '[5]', code: 'function solve(n) {\n  if (n <= 1) return 1;       // base case\n  return n * solve(n - 1);   // recursive case\n}', note: 'A single chain: calls go down to the base case, then the answers multiply on the way back up (unwinding).' },
  { id: 'fib', name: 'Fibonacci (naive)', fn: 'solve', args: '[5]', code: 'function solve(n) {\n  if (n < 2) return n;\n  return solve(n - 1) + solve(n - 2);\n}', note: 'Two calls per call. Dashed nodes repeat a call that already happened: the same subproblem solved again.' },
  { id: 'power', name: 'Fast power', fn: 'solve', args: '[2, 10]', code: 'function solve(base, exp) {\n  if (exp === 0) return 1;\n  const half = solve(base, Math.floor(exp / 2));\n  return exp % 2 ? half * half * base : half * half;\n}', note: 'The problem halves each time: depth is about log₂(exp), not exp.' },
  { id: 'gcd', name: 'Euclid’s gcd', fn: 'solve', args: '[48, 18]', code: 'function solve(a, b) {\n  if (b === 0) return a;\n  return solve(b, a % b);\n}', note: 'A tail call: the answer is passed straight back up unchanged.' },
  { id: 'sum', name: 'Sum of a list', fn: 'solve', args: '[[3, 1, 4, 1]]', code: 'function solve(a, i = 0) {\n  if (i === a.length) return 0;\n  return a[i] + solve(a, i + 1);\n}', note: 'The recursion walks an index through the list; the base case is “past the end”.' },
  { id: 'coin', name: 'Coin change (naive)', fn: 'solve', args: '[[1, 3, 4], 6]', code: 'function solve(coins, amt) {\n  if (amt === 0) return 0;\n  if (amt < 0) return Infinity;       // impossible branch\n  let best = Infinity;\n  for (const c of coins) best = Math.min(best, 1 + solve(coins, amt - c));\n  return best;\n}', note: 'Each call tries every coin. Many branches reach the same remaining amount: that overlap is what dynamic programming removes.' },
];

function layout(tree: CallTree): { x: number[]; y: number[]; w: number; h: number } {
  const x: number[] = new Array(tree.nodes.length).fill(0); const y: number[] = tree.nodes.map((n) => n.depth * 56 + 26); let leaf = 0;
  const go = (id: number): number => { const n = tree.nodes[id]!; if (!n.children.length) { x[id] = 40 + leaf++ * 62; return x[id]!; } const xs = n.children.map(go); x[id] = (xs[0]! + xs[xs.length - 1]!) / 2; return x[id]!; };
  tree.roots.forEach(go);
  return { x, y, w: 40 + Math.max(1, leaf) * 62, h: Math.max(...y, 0) + 34 };
}

function CallTreeView({ tree, events, fn }: { tree: CallTree; events: TraceResult['events']; fn: string }) {
  const milestones = useMemo(() => { const m: number[] = []; events.forEach((e, i) => { if ((e.k === 'call' || e.k === 'ret') && (e.k === 'call' ? e.name === fn : true)) m.push(i); }); return m; }, [events, fn]);
  const [pos, setPos] = useState(0); const [playing, setPlaying] = useState(false); const [speed, setSpeed] = useState(500);
  useEffect(() => { setPos(0); setPlaying(false); }, [events]);
  useEffect(() => { if (!playing) return; if (pos >= milestones.length - 1) { setPlaying(false); return; } const t = window.setTimeout(() => setPos((p) => p + 1), speed); return () => window.clearTimeout(t); }, [playing, pos, milestones.length, speed]);
  const idx = milestones[pos] ?? -1;
  const stack = stackAt(tree, idx);
  const lay = useMemo(() => layout(tree), [tree]);
  const ev = events[idx];
  const tooBig = tree.totalCalls > 150;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn" onClick={() => { setPos(0); setPlaying(false); }} aria-label="Restart">⏮</button>
        <button className="btn" onClick={() => setPos((p) => Math.max(0, p - 1))} disabled={pos === 0}>◀ Back</button>
        <button className="btn" onClick={() => { if (pos >= milestones.length - 1) setPos(0); setPlaying((p) => !p); }}>{playing ? '⏸ Pause' : '▶ Play'}</button>
        <button className="btn" onClick={() => setPos((p) => Math.min(milestones.length - 1, p + 1))} disabled={pos >= milestones.length - 1}>Step ▶</button>
        <label className="flex items-center gap-1 text-muted">Speed<select className="input" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}><option value={1000}>slow</option><option value={500}>normal</option><option value={150}>fast</option></select></label>
        <span className="mono text-muted">event {Math.min(pos + 1, milestones.length)} / {milestones.length}</span>
      </div>
      <input type="range" className="w-full" min={0} max={Math.max(0, milestones.length - 1)} value={pos} onChange={(e) => { setPos(Number(e.target.value)); setPlaying(false); }} aria-label="Position in the execution" />
      <p aria-live="polite" className="min-h-5">
        {ev?.k === 'call' ? <>call <span className="mono">{tree.nodes.find((n) => n.start === idx)?.label}</span>{tree.nodes.find((n) => n.start === idx)?.base ? ' — it will not recurse further (base case or leaf)' : ''}</> : ev?.k === 'ret' ? <>return <span className="mono">{snapText(ev.value)}</span> to the caller (unwinding)</> : 'Press Step to begin.'}
      </p>
      <div className="grid gap-3 md:grid-cols-[1fr_220px]">
        <div className="overflow-auto rounded border border-line bg-bg p-1">
          {tooBig ? <p className="p-3 text-warn">{tree.totalCalls} calls: too many to draw. Use a smaller input. The statistics below still apply.</p> : (
            <svg viewBox={`0 0 ${lay.w} ${lay.h}`} style={{ width: Math.max(lay.w, 240), height: 'auto', maxWidth: 'none' }} role="img" aria-label="Call tree">
              {tree.nodes.filter((n) => n.parent !== null && n.start <= idx).map((n) => <line key={`e${n.id}`} x1={lay.x[n.parent!]} y1={lay.y[n.parent!]} x2={lay.x[n.id]} y2={lay.y[n.id]} stroke="var(--line)" strokeWidth="1.5" />)}
              {tree.nodes.filter((n) => n.start <= idx).map((n) => {
                const done = n.end >= 0 && n.end <= idx; const active = stack.includes(n.id);
                return (
                  <g key={n.id}><rect x={lay.x[n.id]! - 29} y={lay.y[n.id]! - 17} width="58" height="34" rx="5" fill={done ? 'var(--panel2)' : 'var(--sel)'} stroke={active ? 'var(--accent)' : n.repeat ? 'var(--warn)' : 'var(--muted)'} strokeWidth={active ? 2.5 : 1.5} strokeDasharray={n.repeat ? '4 2' : undefined} />
                    {n.base && <rect x={lay.x[n.id]! - 25} y={lay.y[n.id]! - 13} width="50" height="26" rx="3" fill="none" stroke="var(--ok)" strokeWidth="1" />}
                    <text x={lay.x[n.id]} y={lay.y[n.id]! - 3} textAnchor="middle" fontSize="9" fill="var(--fg)">{n.label.length > 11 ? n.label.slice(0, 10) + '…' : n.label}</text>
                    <text x={lay.x[n.id]} y={lay.y[n.id]! + 10} textAnchor="middle" fontSize="10" fontWeight="600" fill={done ? 'var(--ok)' : 'var(--muted)'}>{done ? `→ ${snapText(n.ret)}` : '…'}</text></g>
                );
              })}
            </svg>
          )}
          <p className="px-2 pb-1 text-[11px] text-muted">Blue outline = on the call stack now · green inner box = leaf / base case · dashed amber = this exact call happened before.</p>
        </div>
        <div><div className="text-[11px] uppercase tracking-wide text-muted">Call stack (top first)</div>
          {stack.length === 0 ? <p className="text-muted">empty</p> : <ol className="mono text-[12px]">{[...stack].reverse().map((id, i) => <li key={id} className={i === 0 ? 'text-accent' : 'text-muted'}>{tree.nodes[id]!.label}</li>)}</ol>}
          <div className="mt-2 text-[11px] text-muted">Depth now: {stack.length} · deepest: {tree.maxDepth}</div></div>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 text-[13px] md:grid-cols-4">
        <div><dt className="text-muted">Total calls</dt><dd className="mono">{tree.totalCalls}</dd></div><div><dt className="text-muted">Distinct calls</dt><dd className="mono">{tree.distinctCalls}</dd></div>
        <div><dt className="text-muted">Repeated calls</dt><dd className="mono">{tree.repeatedCalls}{tree.totalCalls ? ` (${Math.round((tree.repeatedCalls / tree.totalCalls) * 100)}%)` : ''}</dd></div><div><dt className="text-muted">Max depth</dt><dd className="mono">{tree.maxDepth}</dd></div>
      </dl>
    </div>
  );
}

function RecursionTab() {
  const [ex, setEx] = useState(EXAMPLES[1]!); const [code, setCode] = useState(ex.code); const [args, setArgs] = useState(ex.args);
  const [res, setRes] = useState<TraceResult | null>(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const run = async (c = code, a = args) => {
    setErr(''); setBusy(true);
    try { setRes(await call<TraceResult>('POST', '/api/trace-free', { code: c, fn: 'solve', args: JSON.parse(a) })); } catch (e) { setErr(e instanceof SyntaxError ? 'Arguments must be a JSON array, e.g. [5] or [[1,3,4], 6].' : (e as Error).message); } finally { setBusy(false); }
  };
  useEffect(() => { void run(ex.code, ex.args); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const tree = useMemo(() => (res?.ok ? buildCallTree(res.events, 'solve') : null), [res]);
  return (
    <div className="space-y-3 p-4">
      <p className="max-w-3xl text-muted">Your recursive function (named <span className="mono">solve</span>) is run in the sandbox with instrumentation, and the tree below is built from the calls that really happened — it is not an animation of a fixed example.</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1 text-muted">Example<select className="input" value={ex.id} onChange={(e) => { const x = EXAMPLES.find((y) => y.id === e.target.value)!; setEx(x); setCode(x.code); setArgs(x.args); void run(x.code, x.args); }}>{EXAMPLES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        <label className="flex items-center gap-1 text-muted">Arguments (JSON)<input className="input mono w-48" value={args} onChange={(e) => setArgs(e.target.value)} /></label>
        <button className="btn btn-primary" onClick={() => void run()} disabled={busy}>{busy ? 'Running…' : 'Run'}</button>
      </div>
      <p className="text-[12px]">{ex.note}</p>
      <textarea className="input mono h-32 w-full max-w-3xl" aria-label="Function code" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} />
      {err && <p className="text-bad" role="alert">{err}</p>}
      {res && !res.ok && <p className="text-warn">{res.message}{res.diagnostics[0] ? ` (${res.diagnostics[0].line}:${res.diagnostics[0].column} ${res.diagnostics[0].message})` : ''}</p>}
      {res?.ok && res.error && <p className="text-bad">The function threw: {res.error.split('\n')[0]}. The tree shows the calls made before the failure.</p>}
      {res?.ok && res.truncated && <p className="text-warn">Trace cut off after {res.events.length} steps.</p>}
      {res?.ok && tree && tree.totalCalls > 0 && <><p>Result: <span className="mono">{res.status === 'ran' ? JSON.stringify(res.actual ?? null) : res.status}</span> <span className="chip ml-1">real execution trace</span></p><CallTreeView tree={tree} events={res.events} fn="solve" /></>}
      {res?.ok && tree && tree.totalCalls === 0 && !res.error && <p className="text-muted">No calls to solve were recorded.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- DP
type Fill = 'guided' | 'partial' | 'blank';
const shuffle = (xs: string[], seed: string): string[] => { let h = 0; for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0; return xs.map((x, i) => ({ x, k: (h * (i + 3) + i * 2654435761) >>> 0 })).sort((a, b) => a.k - b.k).map((o) => o.x); };
const parse = (s: string): number | null => { const t = s.trim().toLowerCase(); if (t === '∞' || t === 'inf' || t === 'infinity') return Infinity; if (t === '' || Number.isNaN(Number(t))) return null; return Number(t); };

function Identify({ p }: { p: DpProblem }) {
  const keys = ['state', 'transition', 'base', 'order', 'answer'] as const;
  const labels = { state: '1. State: what does a cell mean?', transition: '2. Transition: how is a cell computed?', base: '3. Base cases', order: '4. Computation order', answer: '5. Where is the final answer?' };
  const [pick, setPick] = useState<Record<string, string>>({}); const [checked, setChecked] = useState(false); const [blanks, setBlanks] = useState<Record<number, number>>({});
  useEffect(() => { setPick({}); setChecked(false); setBlanks({}); }, [p.id]);
  const rightAll = keys.every((k) => pick[k] === p.identify[k]) && p.recurrence.blanks.every((b, i) => blanks[i] === b.correct);
  return (
    <section className="space-y-3 rounded border border-line p-3">
      <h3 className="font-semibold">A. Identify the five parts</h3>
      {keys.map((k) => (
        <fieldset key={k} className="space-y-1"><legend className="text-muted">{labels[k]}</legend>
          <div className="flex flex-col gap-1">{shuffle([p.identify[k], ...p.wrong[k].slice(0, 2)], p.id + k).map((o) => <label key={o} className={`flex cursor-pointer items-start gap-2 rounded border px-2 py-1 ${pick[k] === o ? 'border-accent' : 'border-line'}`}><input type="radio" name={`${p.id}-${k}`} checked={pick[k] === o} onChange={() => setPick({ ...pick, [k]: o })} /><span className="flex-1">{o}</span>{checked && pick[k] === o && <span className={o === p.identify[k] ? 'text-ok' : 'text-bad'}>{o === p.identify[k] ? '✓' : '✗'}</span>}</label>)}</div></fieldset>
      ))}
      <div><div className="text-muted">Complete the recurrence</div>
        <p className="mono flex flex-wrap items-center gap-1">{p.recurrence.parts.map((part, i) => typeof part === 'string' ? <span key={i}>{part}</span> : (
          <span key={i} className="inline-flex items-center gap-0.5"><select className="input mono" aria-label={`blank ${part.blank + 1}`} value={blanks[part.blank] ?? -1} onChange={(e) => setBlanks({ ...blanks, [part.blank]: Number(e.target.value) })}><option value={-1}>?</option>{p.recurrence.blanks[part.blank]!.options.map((o, k) => <option key={o} value={k}>{o}</option>)}</select>{checked && blanks[part.blank] !== undefined && <span className={blanks[part.blank] === p.recurrence.blanks[part.blank]!.correct ? 'text-ok' : 'text-bad'}>{blanks[part.blank] === p.recurrence.blanks[part.blank]!.correct ? '✓' : '✗'}</span>}</span>))}</p></div>
      <div className="flex items-center gap-2"><button className="btn" onClick={() => setChecked(true)}>Check</button>{checked && (rightAll ? <span className="text-ok">All correct. Now fill the table.</span> : <span className="text-muted">Not quite: revise the marked parts. (Nothing is revealed for you.)</span>)}</div>
    </section>
  );
}

function FillTable({ p }: { p: DpProblem }) {
  const [mode, setMode] = useState<Fill>('guided');
  const [vals, setVals] = useState<Record<string, string>>({}); const [marks, setMarks] = useState<Record<string, boolean>>({});
  const [sel, setSel] = useState<[number, number] | null>(null); const [checks, setChecks] = useState(0); const [reveals, setReveals] = useState(0); const [saved, setSaved] = useState(false);
  const key = (r: number, c: number) => `${r},${c}`;
  const flat = p.cells.flat();
  const prefilled = (cell: DpProblem['cells'][0][0], i: number) => mode === 'blank' ? false : cell.base || (mode === 'guided' && i % 3 === 0);
  const reset = () => { const v: Record<string, string> = {}; flat.forEach((c, i) => { if (prefilled(c, i)) v[key(c.r, c.c)] = show(c.value); }); setVals(v); setMarks({}); setSel(null); setChecks(0); setReveals(0); setSaved(false); };
  useEffect(reset, [p.id, mode]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = flat.length > 0 && flat.every((c) => marks[key(c.r, c.c)] === true);
  useEffect(() => { if (done && !saved) { setSaved(true); void call('POST', '/api/dp/attempt', { problem: p.id, mode, checks, reveals }).catch(() => {}); } }, [done, saved, p.id, mode, checks, reveals]);
  const check = () => {
    const m: Record<string, boolean> = {};
    flat.forEach((c, i) => { const k = key(c.r, c.c); if (prefilled(c, i)) { m[k] = true; return; } const v = parse(vals[k] ?? ''); if (v !== null) m[k] = v === c.value; });
    setMarks(m); setChecks((n) => n + 1);
  };
  const selCell = sel ? p.cells[sel[0]]![sel[1]]! : null;
  const dep = (r: number, c: number) => !!selCell && selCell.deps.some(([a, b]) => a === r && b === c);
  const missing = flat.filter((c) => marks[key(c.r, c.c)] !== true).length;
  return (
    <section className="space-y-2 rounded border border-line p-3">
      <h3 className="font-semibold">B. Fill the table</h3>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1 text-muted">Help<select className="input" value={mode} onChange={(e) => setMode(e.target.value as Fill)}><option value="guided">Guided: base cases and some cells given</option><option value="partial">Partial: only base cases given</option><option value="blank">Independent: empty table (you supply the base cases)</option></select></label>
        <button className="btn btn-primary" onClick={check}>Check my cells</button><button className="btn" onClick={reset}>Start over</button>
        <span className="text-muted">{missing} cell(s) not yet correct · checks: {checks} · revealed: {reveals}</span>
      </div>
      <p className="text-[11px] text-muted">Type a number (∞ for “impossible”). Click a cell’s label button to see which cells it depends on and how they combine; that never gives the value. Wrong cells turn red after Check.</p>
      <div className="overflow-auto"><table className="mono border-collapse text-[12px]"><thead><tr><th />{p.colLabels.map((l, c) => <th key={c} className="px-1 font-normal text-muted">{l}</th>)}</tr></thead>
        <tbody>{p.cells.map((row, r) => <tr key={r}><th className="whitespace-nowrap pr-2 text-right font-normal text-muted">{p.rowLabels[r]}</th>
          {row.map((cell, c) => { const k = key(r, c); const i = r * p.cols + c; const given = prefilled(cell, i); const m = marks[k];
            return <td key={c} className={`border border-line p-0 ${dep(r, c) ? 'bg-sel' : ''} ${sel && sel[0] === r && sel[1] === c ? 'outline outline-2 outline-[var(--accent)]' : ''}`}>
              <input className={`h-7 w-12 bg-transparent text-center ${m === true ? 'text-ok' : m === false ? 'text-bad' : ''} ${given ? 'text-muted' : ''}`} aria-label={`Cell ${p.rowLabels[r]} ${p.colLabels[c]}`} readOnly={given || m === true} value={vals[k] ?? ''} onChange={(e) => { setVals({ ...vals, [k]: e.target.value }); setMarks((mm) => { const n = { ...mm }; delete n[k]; return n; }); }} onFocus={() => setSel([r, c])} /></td>; })}</tr>)}</tbody></table></div>
      {selCell && (
        <div className="rounded border border-line bg-bg p-2">
          <div><b>Cell ({p.rowLabels[selCell.r]}, {p.colLabels[selCell.c]})</b>: {selCell.base ? 'a base case: its value comes from the problem itself, not from other cells.' : <>depends on {selCell.deps.map(([a, b]) => `(${p.rowLabels[a]}, ${p.colLabels[b]})`).join(', ')}. Rule: <span className="mono">{selCell.formula}</span></>}</div>
          {marks[key(selCell.r, selCell.c)] !== true && <button className="btn mt-1" onClick={() => { setVals({ ...vals, [key(selCell.r, selCell.c)]: show(selCell.value) }); setMarks({ ...marks, [key(selCell.r, selCell.c)]: true }); setReveals((n) => n + 1); }}>Reveal this cell (counts as a reveal)</button>}
        </div>
      )}
      {done ? <p className="text-ok" role="status">Table complete{reveals ? ` (${reveals} cell(s) revealed)` : ' with no reveals'}. The answer is the cell at ({p.rowLabels[p.answer[0]]}, {p.colLabels[p.answer[1]]}) = <b>{show(p.cells[p.answer[0]]![p.answer[1]]!.value)}</b>. Order used: {p.identify.order}.</p> : <p className="text-muted">The final answer sits at ({p.rowLabels[p.answer[0]]}, {p.colLabels[p.answer[1]]}).</p>}
    </section>
  );
}

function DpTab() {
  const problems = useMemo(() => DP_PROBLEMS.map((f) => f()), []);
  const wanted = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('dp'); // deep link from the AI Mentor
  const [id, setId] = useState(problems.find((x) => x.id === wanted)?.id ?? problems[0]!.id); const p = problems.find((x) => x.id === id)!;
  return (
    <div className="space-y-3 p-4">
      <p className="max-w-3xl text-muted">Dynamic programming in five steps: <b>state</b>, <b>transition</b>, <b>base cases</b>, <b>order</b>, <b>answer</b>. First identify them, then compute the table yourself. Nothing is filled in for you unless you ask.</p>
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Problem">{problems.map((x) => <button key={x.id} role="tab" aria-selected={x.id === id} className={`btn ${x.id === id ? 'border-accent text-accent' : ''}`} onClick={() => setId(x.id)}>{x.title}</button>)}</div>
      <div className="max-w-3xl"><p>{p.statement}</p><p className="mono text-muted">{p.instance}</p></div>
      <Identify p={p} /><FillTable p={p} />
    </div>
  );
}

// ---------------------------------------------------------------- memo vs naive
interface Cmp { id: string; name: string; naive: string; memo: string; args: string; note: string }
const CMPS: Cmp[] = [
  { id: 'fib', name: 'Fibonacci, n = 6', args: '[6]', naive: 'function solve(n) {\n  if (n < 2) return n;\n  return solve(n - 1) + solve(n - 2);\n}', memo: 'function solve(n) {\n  const memo = new Map();\n  const f = (k) => {\n    if (k < 2) return k;\n    if (memo.has(k)) return memo.get(k);\n    const v = f(k - 1) + f(k - 2);\n    memo.set(k, v);\n    return v;\n  };\n  return f(n);\n}', note: 'Same recurrence; the memoized version stores each answer the first time it is computed.' },
  { id: 'stairs', name: 'Climbing stairs, n = 7', args: '[7]', naive: 'function solve(n) {\n  if (n <= 1) return 1;\n  return solve(n - 1) + solve(n - 2);\n}', memo: 'function solve(n) {\n  const memo = new Map();\n  const f = (k) => {\n    if (k <= 1) return 1;\n    if (memo.has(k)) return memo.get(k);\n    const v = f(k - 1) + f(k - 2);\n    memo.set(k, v);\n    return v;\n  };\n  return f(n);\n}', note: 'Identical structure to Fibonacci: the state is the step number.' },
  { id: 'coin', name: 'Coin change, [1,3,4] and 8', args: '[[1, 3, 4], 8]', naive: 'function solve(coins, amt) {\n  if (amt === 0) return 0;\n  if (amt < 0) return Infinity;\n  let best = Infinity;\n  for (const c of coins) best = Math.min(best, 1 + solve(coins, amt - c));\n  return best;\n}', memo: 'function solve(coins, amt) {\n  const memo = new Map();\n  const f = (a) => {\n    if (a === 0) return 0;\n    if (a < 0) return Infinity;\n    if (memo.has(a)) return memo.get(a);\n    let best = Infinity;\n    for (const c of coins) best = Math.min(best, 1 + f(a - c));\n    memo.set(a, best);\n    return best;\n  };\n  return f(amt);\n}', note: 'The state is the remaining amount; only amt + 1 distinct amounts exist.' },
];

function MemoTab() {
  const [c, setC] = useState(CMPS[0]!); const [out, setOut] = useState<{ naive: TraceResult; memo: TraceResult } | null>(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const go = async (x = c) => {
    setBusy(true); setErr('');
    try { const a = JSON.parse(x.args) as unknown[]; const [naive, memo] = await Promise.all([call<TraceResult>('POST', '/api/trace-free', { code: x.naive, fn: 'solve', args: a }), call<TraceResult>('POST', '/api/trace-free', { code: x.memo, fn: 'solve', args: a })]); setOut({ naive, memo }); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  useEffect(() => { void go(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const nt = out ? buildCallTree(out.naive.events, 'solve') : null; const mt = out ? buildCallTree(out.memo.events, 'f') : null;
  const lastMemo = out?.memo.events.slice().reverse().find((e) => e.k === 'step' && e.vars.memo)?.vars.memo as Snap | undefined;
  const entries = lastMemo && typeof lastMemo === 'object' && !Array.isArray(lastMemo) && (lastMemo as { $: string }).$ === 'Map' ? (lastMemo as { entries: [Snap, Snap][] }).entries : [];
  return (
    <div className="space-y-3 p-4">
      <p className="max-w-3xl text-muted">The same recurrence, solved two ways. Both are really executed and traced; the numbers below are counted from the recorded calls.</p>
      <div className="flex flex-wrap items-center gap-2"><label className="flex items-center gap-1 text-muted">Problem<select className="input" value={c.id} onChange={(e) => { const x = CMPS.find((y) => y.id === e.target.value)!; setC(x); void go(x); }}>{CMPS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label><button className="btn" onClick={() => void go()} disabled={busy}>{busy ? 'Running…' : 'Run again'}</button></div>
      <p>{c.note}</p>{err && <p className="text-bad" role="alert">{err}</p>}
      {out && nt && mt && (
        <>
          <table className="w-full max-w-3xl border-collapse text-[13px]"><thead><tr className="text-left text-muted"><th className="border-b border-line py-1">Version</th><th className="border-b border-line">Result</th><th className="border-b border-line">Calls made</th><th className="border-b border-line">Repeated calls</th><th className="border-b border-line">Max depth</th></tr></thead>
            <tbody><tr><td className="border-b border-line py-1">Plain recursion</td><td className="mono border-b border-line">{snapShow(out.naive.actual)}</td><td className="mono border-b border-line">{nt.totalCalls}</td><td className="mono border-b border-line">{nt.repeatedCalls}</td><td className="mono border-b border-line">{nt.maxDepth}</td></tr>
              <tr><td className="border-b border-line py-1">Memoized</td><td className="mono border-b border-line">{snapShow(out.memo.actual)}</td><td className="mono border-b border-line">{mt.totalCalls}</td><td className="mono border-b border-line">{mt.repeatedCalls}</td><td className="mono border-b border-line">{mt.maxDepth}</td></tr></tbody></table>
          <p>{nt.totalCalls} calls shrink to {mt.totalCalls}: the memoized version does about {(nt.totalCalls / Math.max(1, mt.totalCalls)).toFixed(1)}× less work here, and the gap grows exponentially with n. {JSON.stringify(out.naive.actual) !== JSON.stringify(out.memo.actual) ? <span className="text-bad">The two results differ!</span> : <span className="text-ok">Both give the same answer.</span>}</p>
          {entries.length > 0 && <div><div className="text-[11px] uppercase tracking-wide text-muted">The memo cache at the end ({entries.length} entries: one per distinct subproblem)</div><div className="flex flex-wrap gap-1">{entries.map(([k, v], i) => <span key={i} className="mono border border-line px-1.5">{snapText(k)} → {snapText(v)}</span>)}</div></div>}
          <div className="grid gap-3 lg:grid-cols-2"><div><h3 className="mb-1 font-semibold">Plain recursion</h3><CallTreeView tree={nt} events={out.naive.events} fn="solve" /></div><div><h3 className="mb-1 font-semibold">Memoized (calls to the inner function)</h3><CallTreeView tree={mt} events={out.memo.events} fn="f" /></div></div>
          <p className="text-[11px] text-muted">Counts come from instrumented executions of the code shown in the examples. For tabulation (bottom-up) see the DP tab: it evaluates each state exactly once, in dependency order, without recursion.</p>
        </>
      )}
    </div>
  );
}
const snapShow = (v: unknown): string => (v === null || v === undefined ? '—' : typeof v === 'string' ? v : JSON.stringify(v));

export function RecursionLab() {
  const [tab, setTab] = useState<Tab>(() => (new URLSearchParams(window.location.hash.split('?')[1] ?? '').has('dp') ? 'dp' : 'recursion'));
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div className="flex h-full flex-col" ref={ref}>
      <header className="border-b border-line bg-panel px-3 pt-2"><h1 className="text-base font-semibold">Recursion &amp; Dynamic Programming Lab</h1>
        <div role="tablist" className="mt-1 flex">{([['recursion', 'Recursion'], ['dp', 'DP tables'], ['memo', 'Memoization vs plain']] as [Tab, string][]).map(([t, l]) => <button key={t} role="tab" className="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{l}</button>)}</div></header>
      <div className="min-h-0 flex-1 overflow-auto">{tab === 'recursion' ? <RecursionTab /> : tab === 'dp' ? <DpTab /> : <MemoTab />}</div>
    </div>
  );
}
