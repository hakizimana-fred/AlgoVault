import { useCallback, useEffect, useRef, useState } from 'react';
import type { Finding, RunResult } from '../../shared/types.ts';
import { call, type ProblemSummary, type Settings } from '../lib/api.ts';
import { CodeEditor } from '../components/CodeEditor.tsx';
import { ResultsPanel, fmtVal } from '../components/ResultsPanel.tsx';

type Mode = 'solve' | 'mutation';
interface Meta { id: string; title: string; difficulty: string; skill: string; uses: string[]; properties: string[]; signature: string }
interface Params { size: number; range: number; distribution: string; edgeCases: boolean; stress: boolean }
interface Challenge {
  key: string; label: string; template: string; title: string; seed: number; params: Params; mode: Mode; difficulty: string; statement: string; signature: string; properties: string[]; totalTests: number; code: string;
  examples: { name?: string; input: unknown; expected: unknown }[]; failing?: number;
}
interface RunOut { result: RunResult; findings: Finding[]; fixed: boolean; revealed?: { category: string; line: number; description: string } }
const DISTS = ['random', 'sorted', 'reversed', 'duplicates', 'equal'];
const newSeed = () => 1 + Math.floor(Math.random() * 1_000_000);

export function Challenges({ settings }: { settings: Settings }) {
  const [metas, setMetas] = useState<Meta[]>([]);
  const [mode, setMode] = useState<Mode>('solve');
  const [tid, setTid] = useState('sort-array');
  const [params, setParams] = useState<Params>({ size: 12, range: 50, distribution: 'random', edgeCases: true, stress: true });
  const [seed, setSeed] = useState(newSeed());
  const [ch, setCh] = useState<Challenge | null>(null);
  const [code, setCode] = useState('');
  const [out, setOut] = useState<RunOut | null>(null);
  const [running, setRunning] = useState(false);
  const [hints, setHints] = useState<string[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const timer = useRef(0);
  const latest = useRef({ code: '', key: '' });
  const meta = metas.find((m) => m.id === tid);

  useEffect(() => { call<Meta[]>('GET', '/api/challenges/templates').then(setMetas).catch((e: Error) => setErr(e.message)); }, []);

  const saveDraft = useCallback(() => { const { code: c, key } = latest.current; if (key) void call('PUT', '/api/challenges/draft', { key, code: c }).catch(() => {}); }, []);
  useEffect(() => () => { window.clearTimeout(timer.current); saveDraft(); }, [saveDraft]);

  const generate = async (s = seed) => {
    setErr(''); setBusy(true); setOut(null); setHints([]);
    try {
      const c = await call<Challenge>('POST', '/api/challenges/generate', { template: tid, seed: s, mode, params });
      const d = await call<{ code: string | null }>('GET', `/api/challenges/draft?key=${encodeURIComponent(c.key)}`).catch(() => ({ code: null }));
      setCh(c); setSeed(c.seed); const start = d.code ?? c.code; setCode(start); latest.current = { code: start, key: c.key };
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const onChange = (v: string) => { setCode(v); latest.current.code = v; window.clearTimeout(timer.current); timer.current = window.setTimeout(saveDraft, 600); };

  const run = async () => {
    if (!ch || running) return; setRunning(true); setErr('');
    try { setOut(await call<RunOut>('POST', '/api/challenges/run', { template: ch.template, seed: ch.seed, mode: ch.mode, params: ch.params, language: 'typescript', code: latest.current.code })); } catch (e) { setErr((e as Error).message); } finally { setRunning(false); }
  };
  const hint = async () => {
    if (!ch) return; const level = hints.length + 1;
    try { const r = await call<{ text: string }>('POST', '/api/challenges/reveal', { template: ch.template, seed: ch.seed, mode: ch.mode, params: ch.params, level }); setHints((h) => [...h, r.text]); } catch (e) { setErr((e as Error).message); }
  };
  const fake = { id: 0, title: ch?.title ?? '' } as ProblemSummary;

  return (
    <div className="mx-auto max-w-6xl space-y-3 p-4">
      <header><h1 className="text-base font-semibold">Challenge generator</h1>
        <p className="max-w-3xl text-muted">Fresh practice problems built from verified templates and a trusted reference solution, entirely offline. Expected answers come from the reference; problems with several valid answers are checked by properties instead. <b>These are generated exercises, not LeetCode problems.</b></p></header>

      <section className="space-y-2 rounded border border-line bg-panel p-3" aria-label="Setup">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Kind of challenge">
          <button role="tab" aria-selected={mode === 'solve'} className={`btn ${mode === 'solve' ? 'border-accent text-accent' : ''}`} onClick={() => setMode('solve')}>Write the solution</button>
          <button role="tab" aria-selected={mode === 'mutation'} className={`btn ${mode === 'mutation' ? 'border-accent text-accent' : ''}`} onClick={() => setMode('mutation')}>Find and fix the bug</button>
          <span className="text-[11px] text-muted">{mode === 'solve' ? 'Implement the function from the description.' : 'A correct program with one injected defect (boundary, operator, off-by-one, initial value, missing guard…). Fix it.'}</span>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col text-muted">Template<select className="input" value={tid} onChange={(e) => setTid(e.target.value)}>{metas.map((m) => <option key={m.id} value={m.id}>{m.title} ({m.difficulty})</option>)}</select></label>
          {meta?.uses.includes('size') && <label className="flex flex-col text-muted">Size<input className="input w-20" type="number" min={1} max={500} value={params.size} onChange={(e) => setParams({ ...params, size: Number(e.target.value) })} /></label>}
          {meta?.uses.includes('range') && <label className="flex flex-col text-muted">Value range ±<input className="input w-24" type="number" min={1} value={params.range} onChange={(e) => setParams({ ...params, range: Number(e.target.value) })} /></label>}
          {meta?.uses.includes('distribution') && <label className="flex flex-col text-muted">Distribution<select className="input" value={params.distribution} onChange={(e) => setParams({ ...params, distribution: e.target.value })}>{DISTS.map((d) => <option key={d}>{d}</option>)}</select></label>}
          {meta?.uses.includes('edgeCases') && <label className="flex items-center gap-1"><input type="checkbox" checked={params.edgeCases} onChange={(e) => setParams({ ...params, edgeCases: e.target.checked })} />Edge cases</label>}
          {meta?.uses.includes('stress') && <label className="flex items-center gap-1"><input type="checkbox" checked={params.stress} onChange={(e) => setParams({ ...params, stress: e.target.checked })} />Large stress test</label>}
          <label className="flex flex-col text-muted">Seed<span className="flex gap-1"><input className="input mono w-24" type="number" min={1} value={seed} onChange={(e) => setSeed(Number(e.target.value))} /><button className="btn" onClick={() => setSeed(newSeed())} title="New random seed">🎲</button></span></label>
          <button className="btn btn-primary" onClick={() => void generate()} disabled={busy || !meta}>{busy ? 'Building…' : 'Generate'}</button>
        </div>
        <p className="text-[11px] text-muted">The same template, seed and settings always give the same tests, so you can come back to a challenge later.</p>
      </section>
      {err && <p className="text-bad" role="alert">{err}</p>}

      {ch && (
        <div className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="space-y-3">
            <article className="space-y-2 rounded border border-line bg-panel p-3">
              <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">{ch.title}</h2><span className="chip">{ch.difficulty}</span><span className="chip text-warn">generated · seed {ch.seed}</span></div>
              <p className="whitespace-pre-wrap">{ch.statement}</p>
              <pre className="code">{ch.signature}</pre>
              <div><div className="text-[11px] uppercase tracking-wide text-muted">How answers are checked ({ch.totalTests} tests)</div><ul className="list-disc pl-5">{ch.properties.map((p) => <li key={p}>{p}</li>)}</ul></div>
              <div><div className="text-[11px] uppercase tracking-wide text-muted">Examples</div>{ch.examples.map((e, i) => <pre key={i} className="code mb-1">{e.name ? `# ${e.name}\n` : ''}in:  {fmtVal(e.input, 200)}{'\n'}out: {fmtVal(e.expected, 200)}</pre>)}</div>
            </article>
            {ch.mode === 'mutation' && (
              <section className="space-y-1 rounded border border-line bg-panel p-3" aria-label="Hints">
                <h3 className="font-semibold">Bug hints</h3><p className="text-[11px] text-muted">Run the code first and study the failing test. Hints go one level at a time: kind of bug, then where, then exactly what.</p>
                {hints.map((h, i) => <p key={i} className="rounded border border-line bg-bg p-2"><span className="chip mr-1">level {i + 1}</span>{h}</p>)}
                {hints.length < 3 && !out?.fixed && <button className="btn" onClick={() => void hint()}>{hints.length === 0 ? 'Hint: what kind of bug?' : hints.length === 1 ? 'Hint: which line?' : 'Hint: what exactly changed?'}</button>}
              </section>
            )}
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-2"><button className="btn btn-primary" onClick={() => void run()} disabled={running}>{running ? 'Running…' : '▶ Run all tests'}</button><span className="text-[11px] text-muted">Your code is saved as you type and restored when you generate the same challenge again.</span></div>
            <div className="h-80 overflow-hidden rounded border border-line"><CodeEditor modelKey={`ch:${ch.key}`} language="typescript" value={code} settings={settings} markers={out?.result.diagnostics ?? []} onChange={onChange} onRun={() => void run()} onSubmit={() => void run()} onSave={saveDraft} /></div>
            {out?.fixed && (
              <div className="rounded border border-ok p-3" role="status"><p className="font-semibold text-ok">{ch.mode === 'mutation' ? 'Bug fixed — all tests pass.' : 'All tests pass.'}</p>
                {out.revealed && <p className="mt-1">The injected bug was a <b>{out.revealed.category}</b> bug on line {out.revealed.line}: {out.revealed.description}.</p>}
                <div className="mt-2 flex gap-2"><button className="btn btn-primary" onClick={() => { const s = newSeed(); setSeed(s); void generate(s); }}>Another one</button></div></div>
            )}
            <div className="overflow-auto rounded border border-line bg-panel"><ResultsPanel result={out?.result ?? null} running={running ? 'run' : null} problem={fake} kind={null} testsAreLocal={ch.totalTests} findings={out?.findings ?? []} /></div>
          </div>
        </div>
      )}
    </div>
  );
}
