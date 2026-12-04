import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Snap, TraceEvent, TraceResult } from '../../shared/trace.ts';
import { api, type TestView } from '../lib/api.ts';
import { callStackAt, changedVars, isArr, isInt, isTag, markersFor } from '../lib/trace.ts';
import { fmtVal } from './ResultsPanel.tsx';

const MAX_CELLS = 60;

function Cell({ v }: { v: Snap }) {
  if (isArr(v)) return <span className="mono">[{v.length}…]</span>;
  return <span className="mono">{scalar(v)}</span>;
}
function scalar(v: Snap): string {
  if (v === null) return 'null';
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'object' && !Array.isArray(v)) {
    const o = v as { $: string; name?: string; v?: string; n?: number };
    if (o.$ === 'undefined') return 'undefined';
    if (o.$ === 'fn') return `ƒ ${o.name ?? ''}`;
    if (o.$ === 'ref') return '↺';
    if (o.$ === '…' || o.$ === 'more') return o.n ? `+${o.n} more` : '…';
    if (o.$ === 'bigint') return `${o.v}n`;
    return o.$;
  }
  return String(v);
}

/** Linked-list-like object: { val, next } chain. */
function listChain(v: Snap): Snap[] | null {
  const vals: Snap[] = [];
  let cur: Snap | undefined = v; let guard = 0;
  while (cur && typeof cur === 'object' && !Array.isArray(cur) && (cur as { $: string }).$ === 'obj' && guard++ < 60) {
    const fields: Record<string, Snap> = (cur as { f: Record<string, Snap> }).f;
    if (!('val' in fields) || !('next' in fields)) return guard === 1 ? null : vals;
    vals.push(fields.val!); cur = fields.next;
  }
  if (isTag(cur as Snap, 'ref')) vals.push('↺ cycle');
  return vals.length ? vals : null;
}

function ArrayView({ v, markers, prev }: { v: Snap[]; markers?: Map<number, string[]>; prev?: Snap }) {
  const grid = v.length > 0 && v.every(isArr);
  if (grid) {
    return (
      <table className="mono border-collapse text-[12px]"><tbody>
        {(v as Snap[][]).slice(0, 30).map((row, r) => (
          <tr key={r}><th className="pr-1 text-right font-normal text-muted">{r}</th>
            {row.slice(0, 30).map((c, k) => { const was = isArr(prev as Snap) ? (((prev as Snap[])[r] as Snap[] | undefined) ?? [])[k] : undefined; return <td key={k} className={`min-w-6 border border-line px-1 text-center ${prev !== undefined && JSON.stringify(was) !== JSON.stringify(c) ? 'bg-sel text-accent' : ''}`}>{scalar(c)}</td>; })}</tr>
        ))}
      </tbody></table>
    );
  }
  const shown = v.slice(0, MAX_CELLS);
  return (
    <div className="flex flex-wrap gap-y-1">
      {shown.map((c, i) => {
        const changed = isArr(prev as Snap) && JSON.stringify((prev as Snap[])[i]) !== JSON.stringify(c);
        const m = markers?.get(i);
        return (
          <div key={i} className="flex flex-col items-center">
            <div className={`min-w-8 border border-line px-1.5 text-center ${changed ? 'bg-sel text-accent' : ''} ${m ? 'border-accent' : ''}`}><Cell v={c} /></div>
            <div className="text-[10px] text-muted">{i}</div>
            <div className="h-3 text-[10px] font-semibold text-accent">{m?.join(',')}</div>
          </div>
        );
      })}
      {v.length > MAX_CELLS && <span className="self-center pl-1 text-muted">… {v.length - MAX_CELLS} more</span>}
    </div>
  );
}

function Value({ name, v, prev, vars }: { name: string; v: Snap; prev?: Snap; vars: Record<string, Snap> }) {
  if (isArr(v)) return <ArrayView v={v} prev={prev} markers={v.length && !v.every(isArr) ? markersFor(vars, name, v.length) : undefined} />;
  if (isTag(v, 'Map')) {
    const entries = (v as { entries: [Snap, Snap][] }).entries;
    const before = isTag(prev as Snap, 'Map') ? new Map((prev as { entries: [Snap, Snap][] }).entries.map(([k, x]) => [JSON.stringify(k), JSON.stringify(x)])) : null;
    return entries.length === 0 ? <span className="text-muted">Map(0) — empty</span> : (
      <table className="mono border-collapse text-[12px]"><thead><tr><th className="border border-line px-1.5 text-left font-normal text-muted">key</th><th className="border border-line px-1.5 text-left font-normal text-muted">value</th></tr></thead>
        <tbody>{entries.slice(0, 40).map(([k, x], i) => <tr key={i} className={before && before.get(JSON.stringify(k)) !== JSON.stringify(x) ? 'bg-sel text-accent' : ''}><td className="border border-line px-1.5">{scalar(k)}</td><td className="border border-line px-1.5"><Cell v={x} /></td></tr>)}</tbody></table>
    );
  }
  if (isTag(v, 'Set')) {
    const items = (v as { items: Snap[] }).items;
    const before = isTag(prev as Snap, 'Set') ? new Set((prev as { items: Snap[] }).items.map((x) => JSON.stringify(x))) : null;
    return items.length === 0 ? <span className="text-muted">Set(0) — empty</span> : <div className="flex flex-wrap gap-1">{items.slice(0, 60).map((x, i) => <span key={i} className={`mono border border-line px-1.5 ${before && !before.has(JSON.stringify(x)) ? 'bg-sel text-accent' : ''}`}>{scalar(x)}</span>)}</div>;
  }
  if (isTag(v, 'obj')) {
    const chain = listChain(v);
    if (chain) return <span className="mono">{chain.map((x, i) => <span key={i}>{i > 0 && <span className="text-muted"> → </span>}{typeof x === 'string' && x.startsWith('↺') ? x : scalar(x)}</span>)}<span className="text-muted"> → null</span></span>;
    const o = v as { cls?: string; f: Record<string, Snap> };
    return <TreeOutline v={o} depth={0} />;
  }
  const changed = prev !== undefined && JSON.stringify(prev) !== JSON.stringify(v);
  return <span className={`mono ${changed ? 'text-accent' : ''}`}>{scalar(v)}</span>;
}

function TreeOutline({ v, depth }: { v: { cls?: string; f: Record<string, Snap> }; depth: number }) {
  const keys = Object.keys(v.f);
  return (
    <ul className="mono text-[12px]" style={{ marginLeft: depth ? 12 : 0 }}>
      {v.cls && depth === 0 && <li className="text-muted">{v.cls}</li>}
      {keys.map((k) => { const x = v.f[k]!; return isTag(x, 'obj') ? <li key={k}><span className="text-muted">{k}:</span><TreeOutline v={x as { cls?: string; f: Record<string, Snap> }} depth={depth + 1} /></li> : <li key={k}><span className="text-muted">{k}:</span> {isArr(x) ? `[${x.map(scalar).join(', ')}]` : scalar(x)}</li>; })}
    </ul>
  );
}

function SourceView({ code, line }: { code: string; line: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => code.split('\n'), [code]);
  useEffect(() => { ref.current?.querySelector('[data-cur="1"]')?.scrollIntoView({ block: 'nearest' }); }, [line]);
  return (
    <div ref={ref} className="mono max-h-56 min-w-0 max-w-full overflow-auto rounded border border-line bg-bg text-[12px]" aria-label="Source with current line">
      {lines.map((t, i) => (
        <div key={i} data-cur={i + 1 === line ? '1' : '0'} className={`flex whitespace-pre ${i + 1 === line ? 'bg-sel' : ''}`}>
          <span className="w-8 shrink-0 select-none pr-2 text-right text-muted">{i + 1}</span><span className={i + 1 === line ? 'font-semibold' : ''}>{t || ' '}</span>
        </div>
      ))}
    </div>
  );
}

export function TracePanel({ problemId, code, tests, request }: { problemId: number; code: string; tests: TestView[]; /** asks the panel to trace a given test now (used by the AI Mentor's visualization plans) */ request?: { index: number; key: number } }) {
  const [which, setWhich] = useState<string>('0');
  const [custom, setCustom] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<(TraceResult & { codeAtTrace: string }) | null>(null);
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(600);
  const [err, setErr] = useState('');
  const events: TraceEvent[] = res?.events ?? [];
  const handled = useRef(0);
  useEffect(() => { if (request && request.key !== handled.current) { handled.current = request.key; setWhich(String(request.index)); void run(String(request.index)); } }, [request]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (override?: string) => {
    const which2 = override ?? which;
    setErr(''); setBusy(true); setPlaying(false);
    try {
      let body: { code: string; index?: number; custom?: unknown } = { code };
      if (which2 === 'custom') { try { body = { code, custom: JSON.parse(custom) }; } catch { throw new Error('Custom input must be a JSON array of arguments, e.g. [[2,7,11],9]'); } } else body = { code, index: Number(which2) };
      const r = await api.trace(problemId, body);
      setRes({ ...r, codeAtTrace: code }); setIdx(0);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  const last = events.length - 1;
  useEffect(() => {
    if (!playing) return;
    if (idx >= last) { setPlaying(false); return; }
    const t = window.setTimeout(() => setIdx((i) => Math.min(last, i + 1)), speed);
    return () => window.clearTimeout(t);
  }, [playing, idx, last, speed]);

  const key = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); setIdx((i) => Math.min(last, i + 1)); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
    if (e.key === ' ' && (e.target as HTMLElement).tagName !== 'BUTTON') { e.preventDefault(); setPlaying((p) => !p); }
  }, [last]);

  const cur = events[idx];
  const prevSame = useMemo(() => { if (!cur) return undefined; for (let i = idx - 1; i >= 0; i--) if (events[i]!.depth === cur.depth) return events[i]; return undefined; }, [events, idx, cur]);
  const changed = useMemo(() => changedVars(events, idx), [events, idx]);
  const stack = useMemo(() => callStackAt(events, idx), [events, idx]);
  const stale = res && res.codeAtTrace !== code;

  return (
    <div className="min-w-0 max-w-full space-y-2 p-3 text-[13px] outline-none" tabIndex={0} onKeyDown={key}>
      <p className="text-muted">Runs your code in the sandbox with instrumentation and records what really happens, step by step. Nothing here is a canned animation.</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-w-0 max-w-full items-center gap-1 text-muted">Input
          <select className="input min-w-0 max-w-full" value={which} onChange={(e) => setWhich(e.target.value)}>
            {tests.map((t) => <option key={t.index} value={t.index}>{t.name ?? `Case ${t.index + 1}`}: {fmtVal(t.input, 28)}</option>)}
            <option value="custom">Custom…</option>
          </select></label>
        <button className="btn btn-primary" onClick={() => void run()} disabled={busy}>{busy ? 'Tracing…' : 'Trace'}</button>
      </div>
      {which === 'custom' && <input className="input mono w-full" aria-label="Custom input as JSON array of arguments" placeholder="[[2,7,11,15], 9]" value={custom} onChange={(e) => setCustom(e.target.value)} />}
      {err && <p className="text-bad" role="alert">{err}</p>}
      {res && !res.ok && <div className="rounded border border-line p-2 text-warn">{res.message}{res.diagnostics.length > 0 && <ul className="mono mt-1 text-xs">{res.diagnostics.slice(0, 3).map((d, i) => <li key={i}>{d.line}:{d.column} {d.message}</li>)}</ul>}</div>}
      {res?.ok && (
        <>
          {stale && <p className="text-warn">Your code changed since this trace. Trace again to see the current code.</p>}
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn" onClick={() => { setIdx(0); setPlaying(false); }} aria-label="Restart">⏮</button>
            <button className="btn" onClick={() => setIdx((i) => Math.max(0, i - 1))} disabled={idx === 0} aria-label="Step back">◀ Back</button>
            <button className="btn" onClick={() => { if (idx >= last) setIdx(0); setPlaying((p) => !p); }} aria-label={playing ? 'Pause' : 'Play'}>{playing ? '⏸ Pause' : '▶ Play'}</button>
            <button className="btn" onClick={() => setIdx((i) => Math.min(last, i + 1))} disabled={idx >= last} aria-label="Step forward">Step ▶</button>
            <label className="flex items-center gap-1 text-muted">Speed
              <select className="input" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}><option value={1200}>slow</option><option value={600}>normal</option><option value={250}>fast</option><option value={80}>very fast</option></select></label>
            <span className="mono text-muted">step {events.length ? idx + 1 : 0} / {events.length}</span>
          </div>
          <input type="range" className="w-full" min={0} max={Math.max(0, last)} value={idx} onChange={(e) => { setIdx(Number(e.target.value)); setPlaying(false); }} aria-label="Execution position" />
          <p className="text-[11px] text-muted">
            <span className="chip mr-1">real execution trace</span>
            Test outcome: <b className={res.status === 'passed' ? 'text-ok' : res.status === 'ran' ? '' : 'text-bad'}>{res.status}</b>
            {res.truncated && <span className="text-warn"> · trace cut off after {events.length} steps (limit); choose a smaller input</span>}
            {' · '}←/→ step, Space play
          </p>
          {res.error && <pre className="code text-bad">{res.error}</pre>}
          {cur && (
            <div className="grid min-w-0 grid-cols-1 gap-2">
              <div className="min-w-0 space-y-1">
                <div className="text-[11px] uppercase tracking-wide text-muted">{cur.k === 'call' ? `call ${cur.name}` : cur.k === 'ret' ? 'return' : 'about to run'} · line {cur.line}</div>
                <SourceView code={res.codeAtTrace} line={cur.line} />
                {cur.k === 'ret' && <p className="rounded border border-accent p-1.5">returns <span className="mono"><Value name="" v={cur.value} vars={{}} /></span>{cur.implicit ? <span className="text-muted"> (fell off the end)</span> : null}</p>}
                <div className="text-[11px] uppercase tracking-wide text-muted">Call stack</div>
                {stack.length === 0 ? <p className="text-muted">empty</p> : (
                  <ol className="mono text-[12px]">{[...stack].reverse().map((f, i) => <li key={i} className={i === 0 ? 'text-accent' : 'text-muted'}>{f.name}({Object.entries(f.args).map(([k, a]) => `${k}=${isArr(a) ? `[${a.length}]` : scalar(a)}`).join(', ')})</li>)}</ol>
                )}
              </div>
              <div className="min-w-0 space-y-1.5 overflow-x-auto">
                <div className="text-[11px] uppercase tracking-wide text-muted">Variables <span className="normal-case">(before this line runs; highlighted = changed)</span></div>
                {Object.keys(cur.vars).length === 0 && <p className="text-muted">none in scope</p>}
                {Object.entries(cur.vars).map(([k, v]) => (
                  <div key={k} className={`rounded border border-line p-1.5 ${changed.has(k) ? 'border-accent' : ''}`}>
                    <div className="mb-0.5 mono text-[12px]"><b>{k}</b>{isInt(v) ? ' =' : ''} {isInt(v) && <span className="text-accent">{v}</span>}</div>
                    {!isInt(v) && <Value name={k} v={v} prev={prevSame?.vars[k]} vars={cur.vars} />}
                  </div>
                ))}
                <p className="text-[11px] text-muted">Markers under array cells show integer variables whose current value equals that index.</p>
              </div>
            </div>
          )}
          {events.length === 0 && <p className="text-muted">No steps were recorded (the function may have failed before running any statement).</p>}
        </>
      )}
    </div>
  );
}
