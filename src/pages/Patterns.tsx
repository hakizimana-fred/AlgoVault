import { useCallback, useEffect, useState } from 'react';
import { call } from '../lib/api.ts';
import type { Comparison } from '../../shared/patterns.ts';

type Mode = 'guided' | 'open' | 'blind';
interface Meta { patterns: { id: string; name: string; oneLine: string }[]; modes: { id: Mode; name: string; blurb: string }[]; recommended: { mode: Mode; reason: string }; stats: { total: number; perPattern: { pattern: string; name: string; attempts: number; correct: number; enough: boolean }[]; confusions: { chose: string; instead: string; count: number }[] } }
interface Item { id: string; mode: Mode; reason: string; title: string | null; statement: string; constraints: string; clues: string[]; options: string[] | null }
interface Result {
  attemptId: number; grade: { correct: boolean; viaAlternative: boolean; note: string }; detected?: string[];
  reveal: { title: string; primary: string; also: string[]; straightforward: string; inefficiency: string; signals: string[]; why: string; compare: Comparison[] | null };
}

export function Patterns() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [mode, setMode] = useState<Mode>('guided');
  const [item, setItem] = useState<Item | null>(null);
  const [straight, setStraight] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [why, setWhy] = useState('');
  const [res, setRes] = useState<Result | null>(null);
  const [selfGraded, setSelfGraded] = useState(false);
  const [err, setErr] = useState('');
  const name = (id: string) => meta?.patterns.find((p) => p.id === id)?.name ?? id;

  const loadMeta = useCallback(() => call<Meta>('GET', '/api/patterns/meta').then((m) => { setMeta(m); return m; }), []);
  const next = useCallback(async (m: Mode, not?: string) => {
    setErr(''); setRes(null); setStraight(''); setChosen([]); setText(''); setWhy(''); setSelfGraded(false);
    try { setItem(await call<Item>('GET', `/api/patterns/next?mode=${m}${not ? `&not=${not}` : ''}`)); } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => { void loadMeta().then((m) => { setMode(m.recommended.mode); void next(m.recommended.mode); }).catch((e: Error) => setErr(e.message)); }, [loadMeta, next]);

  const submit = async () => {
    if (!item) return; setErr('');
    try {
      const r = await call<Result>('POST', `/api/patterns/${item.id}/answer`, { mode, straightforward: straight, reasoning: why, ...(mode === 'blind' ? { text } : { chosen }) });
      setRes(r); void loadMeta();
    } catch (e) { setErr((e as Error).message); }
  };
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  if (!meta) return <p className="p-4 text-muted">{err || 'Loading…'}</p>;
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <header className="space-y-1">
        <h1 className="text-base font-semibold">Pattern Trainer</h1>
        <p className="text-muted">Learn to recognise which technique a problem calls for. The scaffolding is removed step by step: guided → open → blind. These are original problem descriptions written for AlgoVault, not LeetCode statements.</p>
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Mode">
          {meta.modes.map((m) => <button key={m.id} role="tab" aria-selected={mode === m.id} className={`btn ${mode === m.id ? 'border-accent text-accent' : ''}`} title={m.blurb} onClick={() => { setMode(m.id); void next(m.id); }}>{m.name}{meta.recommended.mode === m.id ? ' ★' : ''}</button>)}
          <span className="text-[11px] text-muted">★ {meta.recommended.reason}</span>
        </div>
      </header>
      {err && <p className="text-bad" role="alert">{err}</p>}

      {item && (
        <article className="space-y-3 rounded border border-line bg-panel p-3" aria-label="Problem">
          <div className="flex items-baseline justify-between gap-2"><h2 className="font-semibold">{item.title ?? 'Unlabelled problem'}</h2><span className="chip">{item.mode}</span></div>
          <p>{item.statement}</p>
          <p className="text-muted">Constraints: {item.constraints}</p>
          <p className="text-[11px] text-muted">{item.reason}</p>

          <section className="space-y-1"><h3 className="font-semibold">1. What would a straightforward solution do, and what would it cost?</h3>
            <textarea className="input h-16 w-full" aria-label="Straightforward solution" disabled={!!res} value={straight} onChange={(e) => setStraight(e.target.value)} placeholder="Describe the simplest correct approach and roughly how its running time grows." /></section>

          <section className="space-y-1"><h3 className="font-semibold">2. Which technique fits?</h3>
            {item.clues.length > 0 && <ul className="list-disc pl-5 text-muted">{item.clues.map((c) => <li key={c}>{c}</li>)}</ul>}
            {mode === 'blind' ? (
              <textarea className="input h-14 w-full" aria-label="Technique in your own words" disabled={!!res} value={text} onChange={(e) => setText(e.target.value)} placeholder="Name the technique(s) in your own words, e.g. “a hash map of seen values”." />
            ) : (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Candidate patterns">{item.options!.map((o) => <label key={o} className={`btn cursor-pointer ${chosen.includes(o) ? 'border-accent text-accent' : ''}`}><input className="sr-only" type="checkbox" checked={chosen.includes(o)} disabled={!!res} onChange={() => toggle(o)} />{name(o)}</label>)}</div>
            )}
            <p className="text-[11px] text-muted">Pick the one or two that fit best (more than three counts as guessing).</p></section>

          <section className="space-y-1"><h3 className="font-semibold">3. Why does it fit? What in the problem points to it?</h3>
            <textarea className="input h-16 w-full" aria-label="Why it fits" disabled={!!res} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Which features of the statement led you there?" /></section>

          {!res && <button className="btn btn-primary" onClick={() => void submit()}>Check my answer</button>}
        </article>
      )}

      {res && item && (
        <section className="space-y-2 rounded border border-line bg-panel p-3" aria-live="polite" aria-label="Result">
          <p className={`font-semibold ${res.grade.correct || selfGraded ? 'text-ok' : 'text-bad'}`}>{res.grade.correct || selfGraded ? (res.grade.viaAlternative ? 'Valid alternative' : 'Correct') : 'Not this time'} <span className="font-normal text-muted">— {res.grade.note}</span></p>
          {mode === 'blind' && <p className="text-muted">Matched in your text: {res.detected && res.detected.length ? res.detected.map(name).join(', ') : 'no known technique name'}. (Keyword matching is approximate.)
            {!res.grade.correct && !selfGraded && <> <button className="btn ml-1" onClick={async () => { await call('POST', `/api/patterns/attempts/${res.attemptId}/self-grade`, {}); setSelfGraded(true); void loadMeta(); }}>My wording meant the same thing</button></>}</p>}
          <p>Intended pattern: <b>{name(res.reveal.primary)}</b>{res.reveal.also.length > 0 && <span className="text-muted"> (also acceptable: {res.reveal.also.map(name).join(', ')})</span>}</p>
          <div className="grid gap-2 md:grid-cols-2">
            <div className="rounded border border-line bg-bg p-2"><div className="text-[11px] uppercase tracking-wide text-muted">The straightforward approach</div>{res.reveal.straightforward}<div className="mt-1 text-muted">{res.reveal.inefficiency}</div></div>
            <div className="rounded border border-line bg-bg p-2"><div className="text-[11px] uppercase tracking-wide text-muted">Signals in the statement</div><ul className="list-disc pl-4">{res.reveal.signals.map((s) => <li key={s}>{s}</li>)}</ul></div>
          </div>
          <p><span className="text-muted">Why it works: </span>{res.reveal.why}</p>
          {res.reveal.compare && (
            <div><div className="mb-1 text-[11px] uppercase tracking-wide text-muted">Comparing valid approaches</div>
              <table className="w-full border-collapse text-[13px]"><thead><tr className="text-left text-muted"><th className="border-b border-line py-1">Approach</th><th className="border-b border-line">Time</th><th className="border-b border-line">Space</th><th className="border-b border-line">To write</th><th className="border-b border-line">Trade-off</th></tr></thead>
                <tbody>{res.reveal.compare.map((c) => <tr key={c.name} className="align-top"><td className="border-b border-line py-1">{c.name}</td><td className="mono border-b border-line">{c.time}</td><td className="mono border-b border-line">{c.space}</td><td className="border-b border-line">{c.effort}</td><td className="border-b border-line text-muted">{c.tradeoff}</td></tr>)}</tbody></table></div>
          )}
          <button className="btn btn-primary" onClick={() => void next(mode, item.id)}>Next problem</button>
        </section>
      )}

      <details className="rounded border border-line p-3"><summary className="cursor-pointer font-semibold">Your pattern record ({meta.stats.total} answers)</summary>
        <table className="mt-2 w-full border-collapse text-[13px]"><tbody>{meta.stats.perPattern.filter((p) => p.attempts > 0).map((p) => <tr key={p.pattern}><td className="border-b border-line py-0.5">{p.name}</td><td className="mono border-b border-line text-right">{p.correct}/{p.attempts}</td><td className="border-b border-line pl-3 text-muted">{p.enough ? `${Math.round((p.correct / p.attempts) * 100)}%` : 'too few answers to say'}</td></tr>)}</tbody></table>
        {meta.stats.perPattern.every((p) => p.attempts === 0) && <p className="text-muted">Nothing yet.</p>}
        {meta.stats.confusions.length > 0 && <div className="mt-2"><div className="text-[11px] uppercase tracking-wide text-muted">Repeated mix-ups</div><ul className="list-disc pl-5">{meta.stats.confusions.map((c) => <li key={c.chose + c.instead}>You chose <b>{name(c.chose)}</b> where <b>{name(c.instead)}</b> was intended ({c.count}×).</li>)}</ul></div>}
      </details>
    </div>
  );
}
