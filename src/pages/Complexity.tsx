import { useEffect, useMemo, useState } from 'react';
import { CLASSES, PREDICTIONS, growthOf, predictionFor, type BenchSeries, type ExerciseView, type ExperimentMeta, type PredictionId } from '../../shared/complexity.ts';
import { call } from '../lib/api.ts';
import { ComplexityMentor } from './AiMentor.tsx';
import { GrowthChart } from '../components/GrowthChart.tsx';

type Tab = 'learn' | 'experiments' | 'practice' | 'mentor';
interface BenchOut { experiment: string; series: BenchSeries[]; isolation: string; repeats: number; notes: string[] }

function Learn() {
  return (
    <div className="max-w-3xl space-y-4 p-4">
      <section>
        <h2 className="text-base font-semibold">What complexity measures</h2>
        <p className="mt-1">Complexity describes how the amount of work grows as the input grows — not how fast a program runs on your machine today. Constant factors and small inputs hide it; large inputs reveal it. We write <span className="mono">n</span> for the input size and keep only the term that dominates when n is large.</p>
      </section>
      <table className="w-full border-collapse text-[13px]">
        <thead><tr className="text-left text-muted"><th className="border-b border-line py-1">Class</th><th className="border-b border-line">Name</th><th className="border-b border-line">Typical example</th><th className="border-b border-line">Steps at n = 1,000</th><th className="border-b border-line">If n doubles</th></tr></thead>
        <tbody>{CLASSES.map((c) => <tr key={c.name}><td className="mono border-b border-line py-1">{c.name}</td><td className="border-b border-line">{c.title}</td><td className="border-b border-line">{c.example}</td><td className="mono border-b border-line">{c.n1000}</td><td className="border-b border-line">{c.note}</td></tr>)}</tbody>
      </table>
      <section className="space-y-2">
        <h3 className="font-semibold">Other ideas you need</h3>
        <ul className="list-disc space-y-1 pl-5">
          <li><b>Auxiliary space</b> is the extra memory your algorithm allocates beyond the input (including the call stack of recursion). Two Sum with a Map: O(n) extra space; all-pairs: O(1).</li>
          <li><b>Best, average and worst case</b> are different inputs for the same code. Linear search: best O(1) (first element), worst O(n) (last or missing). Interviews and limits usually mean the worst case; quicksort is a classic example where average O(n log n) and worst O(n²) differ.</li>
          <li><b>Amortized cost</b> averages occasional expensive steps over many cheap ones. A dynamic array’s push is O(1) amortized even though an occasional push copies the whole array, because the copies are geometrically rare.</li>
          <li><b>Reading constraints:</b> a typical machine does roughly 10⁸ simple operations per second. If n ≤ 10⁵, O(n²) (10¹⁰) is too slow; O(n log n) is fine. If n ≤ 20, O(2ⁿ) is fine. If n ≤ 10, O(n!) is fine.</li>
        </ul>
      </section>
      <section className="rounded border border-line p-3">
        <h3 className="font-semibold">Why measured time does not prove a complexity class</h3>
        <p className="mt-1">Timings depend on the hardware, the JavaScript engine’s optimizer (code gets faster after warm-up), memory caches, background load, and the particular inputs. A few sizes can only be consistent or inconsistent with a prediction. The experiments here are for building intuition about how curves bend; the proof comes from reasoning about the code. That is why each experiment asks for your prediction first.</p>
      </section>
    </div>
  );
}

function Experiments() {
  const [list, setList] = useState<ExperimentMeta[]>([]);
  const [id, setId] = useState('two-sum');
  const [preds, setPreds] = useState<Record<string, PredictionId>>({});
  const [useCustom, setUseCustom] = useState(false);
  const [customCode, setCustomCode] = useState('function solve(nums, target) {\n  // your implementation (plain JavaScript or TypeScript)\n  return [];\n}');
  const [out, setOut] = useState<BenchOut | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { void call<ExperimentMeta[]>('GET', '/api/complexity/experiments').then(setList).catch((e: Error) => setErr(e.message)); }, []);
  const exp = list.find((e) => e.id === id);
  useEffect(() => { setPreds({}); setOut(null); setErr(''); }, [id]);
  if (!exp) return <p className="p-4 text-muted">{err || 'Loading…'}</p>;
  const ids = [...exp.impls.map((i) => i.id), ...(useCustom ? ['custom'] : [])];
  const ready = ids.every((i) => preds[i]);

  const run = async () => {
    setBusy(true); setErr(''); setOut(null);
    try { setOut(await call<BenchOut>('POST', '/api/complexity/run', { experiment: id, predictions: preds, ...(useCustom ? { custom: { name: 'Your code', code: customCode } } : {}) })); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="max-w-3xl space-y-3 p-4">
      <label className="flex items-center gap-2 text-muted">Experiment
        <select className="input" value={id} onChange={(e) => setId(e.target.value)}>{list.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</select></label>
      <p>{exp.blurb}</p>
      <p className="text-[11px] text-muted">Input sizes: {exp.sizes.join(', ')} ({exp.unit}). Signature: <span className="mono">{exp.signature}</span></p>

      <section className="space-y-2 rounded border border-line p-3">
        <h3 className="font-semibold">1. Predict first</h3>
        <p className="text-muted">When the input size doubles, what happens to the running time of each implementation?</p>
        {exp.impls.map((i) => (
          <div key={i.id} className="flex flex-wrap items-center gap-2">
            <span className="w-56 shrink-0">{i.name}</span>
            {PREDICTIONS.map((p) => <label key={p.id} className={`btn cursor-pointer ${preds[i.id] === p.id ? 'border-accent text-accent' : ''}`}><input className="sr-only" type="radio" name={`pred-${i.id}`} checked={preds[i.id] === p.id} onChange={() => setPreds({ ...preds, [i.id]: p.id })} />{p.label}</label>)}
          </div>
        ))}
        <label className="flex items-center gap-2"><input type="checkbox" checked={useCustom} onChange={(e) => setUseCustom(e.target.checked)} />Also benchmark my own implementation</label>
        {useCustom && (
          <>
            <textarea className="input mono h-28 w-full" aria-label="Your implementation" value={customCode} onChange={(e) => setCustomCode(e.target.value)} spellCheck={false} />
            <div className="flex flex-wrap items-center gap-2"><span className="w-56 shrink-0">Your code</span>
              {PREDICTIONS.map((p) => <label key={p.id} className={`btn cursor-pointer ${preds.custom === p.id ? 'border-accent text-accent' : ''}`}><input className="sr-only" type="radio" name="pred-custom" checked={preds.custom === p.id} onChange={() => setPreds({ ...preds, custom: p.id })} />{p.label}</label>)}</div>
          </>
        )}
        <button className="btn btn-primary" onClick={() => void run()} disabled={!ready || busy}>{busy ? 'Measuring in the sandbox…' : ready ? 'Run experiment' : 'Make a prediction for each to run'}</button>
      </section>
      {err && <p className="text-bad" role="alert">{err}</p>}

      {out && (
        <section className="space-y-3 rounded border border-line p-3" aria-live="polite">
          <h3 className="font-semibold">2. Measured results</h3>
          <GrowthChart series={out.series} unit={exp.unit.split(' (')[0]!} />
          <table className="w-full border-collapse text-[13px]">
            <thead><tr className="text-left text-muted"><th className="border-b border-line py-1">Implementation</th><th className="border-b border-line">Analysis says</th><th className="border-b border-line">You predicted</th><th className="border-b border-line">Measured growth when n doubles</th></tr></thead>
            <tbody>{out.series.map((s) => {
              const g = growthOf(s.points);
              const slow = s.points.some((p) => p.status === 'timeout');
              const measured = g ? predictionFor(g.doublingRatio) : null;
              const mine = preds[s.id];
              return (
                <tr key={s.id} className="align-top">
                  <td className="border-b border-line py-1">{s.name}</td>
                  <td className="mono border-b border-line">{s.claimedTime}<div className="text-muted">space {s.claimedSpace || '—'}</div></td>
                  <td className="border-b border-line">{PREDICTIONS.find((p) => p.id === mine)?.label ?? '—'}</td>
                  <td className="border-b border-line">{g ? <><span className="mono">≈ {g.doublingRatio.toFixed(1)}×</span> (fitted exponent ≈ {g.exponent.toFixed(2)}, largest sizes){mine && measured && <div className={mine === measured ? 'text-ok' : 'text-warn'}>{mine === measured ? '✓ matches your prediction' : `✗ measured is in the “${PREDICTIONS.find((p) => p.id === measured)!.label}” range`}</div>}</> : <span className="text-muted">too fast to measure reliably (near the timer/start-up floor){slow ? '' : ''}</span>}{slow && <div className="text-warn">some sizes hit the time limit</div>}</td>
                </tr>
              );
            })}</tbody>
          </table>
          <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-muted">{out.notes.map((n) => <li key={n}>{n}</li>)}<li>Very small times (well under 1 ms) include fixed overhead and are mostly noise; look at the right-hand side of the chart.</li></ul>
          <p className="text-[11px] text-muted">Isolation: {out.isolation}</p>
        </section>
      )}
    </div>
  );
}

function Practice() {
  const [data, setData] = useState<{ exercises: ExerciseView[]; progress: Record<string, { solved: boolean; attempts: number }> } | null>(null);
  const [i, setI] = useState(0);
  const [choice, setChoice] = useState('');
  const [why, setWhy] = useState('');
  const [fb, setFb] = useState<{ correct: boolean; answer: string; explanation: string } | null>(null);
  const [err, setErr] = useState('');
  const load = () => call<typeof data>('GET', '/api/complexity/exercises').then(setData).catch((e: Error) => setErr(e.message));
  useEffect(() => { void load(); }, []);
  const ex = data?.exercises[i];
  const solved = useMemo(() => Object.values(data?.progress ?? {}).filter((p) => p.solved).length, [data]);
  if (!data || !ex) return <p className="p-4 text-muted">{err || 'Loading…'}</p>;
  const submit = async () => {
    setErr('');
    try { setFb(await call('POST', `/api/complexity/exercises/${ex.id}/answer`, { choice, reasoning: why })); await load(); } catch (e) { setErr((e as Error).message); }
  };
  const go = (n: number) => { setI(n); setChoice(''); setWhy(''); setFb(null); setErr(''); };
  return (
    <div className="max-w-3xl space-y-3 p-4">
      <p className="text-muted">Classify each snippet and explain why in your own words. The explanation is saved with your answer; it is not auto-graded, so compare it with the explanation shown afterwards. Solved {solved}/{data.exercises.length}.</p>
      <div className="flex flex-wrap gap-1" role="tablist" aria-label="Exercises">{data.exercises.map((e, k) => <button key={e.id} role="tab" aria-selected={k === i} className={`btn ${k === i ? 'border-accent' : ''}`} onClick={() => go(k)}>{k + 1}{data.progress[e.id]?.solved ? ' ✓' : ''}</button>)}</div>
      <h3 className="font-semibold">{ex.question} <span className="chip ml-1">{ex.kind}</span></h3>
      <pre className="code max-h-72">{ex.code}</pre>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Complexity class">{ex.choices.map((c) => <label key={c} className={`btn cursor-pointer ${choice === c ? 'border-accent text-accent' : ''}`}><input className="sr-only" type="radio" name="cx" checked={choice === c} onChange={() => setChoice(c)} disabled={!!fb} /><span className="mono">{c}</span></label>)}</div>
      <textarea className="input h-20 w-full" aria-label="Your reasoning" placeholder="Why? Describe what grows and how often each part runs." value={why} onChange={(e) => setWhy(e.target.value)} disabled={!!fb} />
      {!fb && <button className="btn btn-primary" onClick={() => void submit()} disabled={!choice}>Check my answer</button>}
      {err && <p className="text-bad" role="alert">{err}</p>}
      {fb && (
        <div className="space-y-1 rounded border border-line p-3" role="status">
          <p className={fb.correct ? 'font-semibold text-ok' : 'font-semibold text-bad'}>{fb.correct ? 'Correct' : `Not quite — the answer is ${fb.answer}`}</p>
          <p>{fb.explanation}</p>
          <p className="text-muted">Compare with what you wrote: did your reasoning name the same part of the code as the cause?</p>
          <div className="flex gap-2"><button className="btn" onClick={() => go(i)}>Try again</button>{i + 1 < data.exercises.length && <button className="btn btn-primary" onClick={() => go(i + 1)}>Next</button>}</div>
        </div>
      )}
    </div>
  );
}

export function Complexity() {
  const [tab, setTab] = useState<Tab>('learn');
  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-line bg-panel px-3 pt-2"><h1 className="text-base font-semibold">Complexity Lab</h1>
        <div role="tablist" className="mt-1 flex">{(['learn', 'experiments', 'practice', 'mentor'] as Tab[]).map((t) => <button key={t} role="tab" className="tab capitalize" aria-selected={tab === t} onClick={() => setTab(t)}>{t}</button>)}</div></header>
      <div className="min-h-0 flex-1 overflow-auto">{tab === 'learn' ? <Learn /> : tab === 'experiments' ? <Experiments /> : tab === 'practice' ? <Practice /> : <ComplexityMentor />}</div>
    </div>
  );
}
