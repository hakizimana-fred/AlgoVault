import { useCallback, useEffect, useRef, useState } from 'react';
import type { Finding, RunResult } from '../../shared/types.ts';
import { call, fmtDate, type ProblemSummary, type Settings } from '../lib/api.ts';
import { CodeEditor } from '../components/CodeEditor.tsx';
import { ResultsPanel } from '../components/ResultsPanel.tsx';

type Status = 'strong' | 'partial' | 'weak' | 'not shown';
interface Dim { id: string; name: string; status: Status; facts: string[]; next: string }
interface Feedback {
  dimensions: Dim[]; note: string;
  reveal: { title: string; approach: string; techniques: string[]; mainReference: string; variationReference: string; variationStatement: string };
  detail: { mainFindings: Finding[]; variationFindings: Finding[] }; seconds: Record<string, number>;
  answers: Record<string, unknown>; codes: { implement?: string; variation?: string };
}
interface View {
  id: number; stage: string; stages: string[]; title: string | null; statement: string; signature: string; constraintsText: string; complexityChoices: string[];
  answers: { understand: string | null; constraints: { choice: string; text: string } | null; approach: string | null; complexity: { time: string; space: string } | null; justify: string | null; adapt: string | null };
  code: { implement: string; variation: string }; runs: { implement: number; variation: number };
  variation: { statement: string; signature: string; twist: string } | null; feedback: Feedback | null; stageSeconds: Record<string, number>; startedAt: string;
}
interface HistoryRow { id: number; stage: string; startedAt: string; finishedAt: string | null; title: string | null; dimensions: { id: string; name: string; status: Status }[] | null }

const LABEL: Record<string, string> = { understand: '1 Understand', constraints: '2 Constraints', approach: '3 Approach', implement: '4 Implement', complexity: '5 Complexity', justify: '6 Justify', variation: '7 Variation' };
const BADGE: Record<Status, { icon: string; cls: string; label: string }> = { strong: { icon: '✓', cls: 'text-ok', label: 'strong' }, partial: { icon: '◐', cls: 'text-warn', label: 'partial' }, weak: { icon: '✗', cls: 'text-bad', label: 'weak' }, 'not shown': { icon: '–', cls: 'text-muted', label: 'not shown' } };
const Chip = ({ s }: { s: Status }) => <span className={`chip ${BADGE[s].cls}`}><span aria-hidden>{BADGE[s].icon}</span> {BADGE[s].label}</span>;

function Feedback({ fb }: { fb: Feedback }) {
  return (
    <div className="space-y-4">
      <section><h2 className="text-base font-semibold">Feedback</h2><p className="text-muted">{fb.note}</p></section>
      <div className="grid gap-3 md:grid-cols-2">{fb.dimensions.map((d) => (
        <article key={d.id} className="space-y-1 rounded border border-line bg-panel p-3"><div className="flex items-center justify-between"><h3 className="font-semibold">{d.name}</h3><Chip s={d.status} /></div>
          <ul className="list-disc pl-4">{d.facts.map((f, i) => <li key={i}>{f}</li>)}</ul>{d.next && <p className="text-muted">{d.next}</p>}</article>))}</div>
      <section className="space-y-2 rounded border border-line bg-panel p-3"><h3 className="font-semibold">What this problem was</h3><p><b>{fb.reveal.title}</b></p><p>{fb.reveal.approach}</p>
        <details><summary className="cursor-pointer text-muted">Reference solution (main problem)</summary><pre className="code max-h-72">{fb.reveal.mainReference}</pre></details>
        <details><summary className="cursor-pointer text-muted">The variation and its reference solution</summary><p className="my-1">{fb.reveal.variationStatement}</p><pre className="code max-h-72">{fb.reveal.variationReference}</pre></details></section>
      {(fb.detail.mainFindings.length > 0 || fb.detail.variationFindings.length > 0) && (
        <section className="rounded border border-line bg-panel p-3"><h3 className="font-semibold">What the Detective sees in your final code</h3><p className="text-[11px] text-muted">Only shown now that the trial is over.</p>
          <ul className="mt-1 list-disc space-y-1 pl-4">{[...fb.detail.mainFindings.map((f) => ({ f, w: 'main' })), ...fb.detail.variationFindings.map((f) => ({ f, w: 'variation' }))].map(({ f, w }, i) => <li key={i}><span className="chip mr-1">{w}</span><span className="chip mr-1">{f.confidence}</span>{f.symptom} <span className="text-muted">— {f.hint}</span></li>)}</ul></section>
      )}
      <details className="rounded border border-line p-3"><summary className="cursor-pointer font-semibold">Your answers and time per step</summary>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">{Object.entries(fb.answers).filter(([, v]) => v).map(([k, v]) => <><dt key={k + 'k'} className="text-muted">{k}</dt><dd key={k + 'v'} className="whitespace-pre-wrap">{typeof v === 'string' ? v : JSON.stringify(v)}</dd></>)}</dl>
        <p className="mt-2 text-muted">Seconds per step: {Object.entries(fb.seconds).map(([k, v]) => `${k} ${v}`).join(' · ')}</p></details>
    </div>
  );
}

export function Trials({ settings }: { settings: Settings }) {
  const [v, setV] = useState<View | null>(null);
  const [hist, setHist] = useState<HistoryRow[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState(''); const [choice, setChoice] = useState(''); const [tm, setTm] = useState(''); const [sp, setSp] = useState('');
  const [code, setCode] = useState(''); const [run, setRun] = useState<RunResult | null>(null); const [running, setRunning] = useState(false);
  const timer = useRef(0); const latest = useRef({ code: '', id: 0 });

  const loadHist = useCallback(() => call<HistoryRow[]>('GET', '/api/trials').then(setHist).catch(() => {}), []);
  useEffect(() => { void loadHist(); }, [loadHist]);

  const show = useCallback((x: View) => {
    setV(x); setErr(''); setText(''); setChoice(''); setTm(''); setSp(''); setRun(null);
    const c = x.stage === 'variation' ? x.code.variation : x.code.implement; setCode(c); latest.current = { code: c, id: x.id };
  }, []);
  const open = async (id: number) => { try { show(await call<View>('GET', `/api/trials/${id}`)); } catch (e) { setErr((e as Error).message); } };
  const start = async () => { setBusy(true); try { show(await call<View>('POST', '/api/trials', {})); void loadHist(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const flush = useCallback(() => { const { code: c, id } = latest.current; if (id) void call('PUT', `/api/trials/${id}/code`, { code: c }).catch(() => {}); }, []);
  useEffect(() => () => { window.clearTimeout(timer.current); }, []);
  const onChange = (c: string) => { setCode(c); latest.current.code = c; window.clearTimeout(timer.current); timer.current = window.setTimeout(flush, 600); };

  const submit = async (body: Record<string, unknown>) => {
    if (!v) return; setBusy(true); setErr('');
    try { const nv = await call<View>('POST', `/api/trials/${v.id}/answer`, { stage: v.stage, ...body }); show(nv); void loadHist(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const runCode = async () => {
    if (!v || running) return; setRunning(true); setErr('');
    try { const r = await call<{ result: RunResult }>('POST', `/api/trials/${v.id}/run`, { code: latest.current.code, language: 'typescript' }); setRun(r.result); setV((x) => (x ? { ...x, runs: { ...x.runs, [x.stage === 'variation' ? 'variation' : 'implement']: x.runs[x.stage === 'variation' ? 'variation' : 'implement'] + 1 } } : x)); } catch (e) { setErr((e as Error).message); } finally { setRunning(false); }
  };
  const abandon = async () => { if (!v || !window.confirm('Abandon this trial? It will be recorded as abandoned and you will not see feedback.')) return; try { await call('POST', `/api/trials/${v.id}/abandon`, {}); setV(null); void loadHist(); } catch (e) { setErr((e as Error).message); } };
  const fake = { id: 0, title: '' } as ProblemSummary;

  // ---------------------------------------------------------------- landing
  if (!v) {
    const openTrial = hist.find((h) => !h.finishedAt);
    return (
      <div className="mx-auto max-w-4xl space-y-4 p-4">
        <header className="space-y-1"><h1 className="text-base font-semibold">Wizard Trials</h1>
          <p className="max-w-3xl text-muted">A mastery check. You get an unfamiliar problem with no topic and no hints, and you work through seven steps: understand it, read the constraints, plan, implement, state the complexity, justify your design, and solve a related variation. Afterwards you get detailed feedback on <b>separate dimensions</b>. There is no single score, because a trial can show strong correctness and a weak explanation.</p></header>
        <section className="rounded border border-line bg-panel p-3"><h2 className="mb-1 font-semibold">Rules</h2>
          <ul className="list-disc pl-5"><li>No hints, no Coach, no Detective while a trial is open. Test results (pass/fail, expected vs actual) are shown as usual.</li><li>Each answer is locked when you move on, so your plan really comes before your code.</li><li>You can run your code as often as you like; every run is recorded.</li><li>The problem’s title and technique stay hidden until the end.</li><li>Your code and answers are saved as you go; reopen the trial to continue after a crash.</li></ul>
          <div className="mt-2 flex gap-2">{openTrial ? <button className="btn btn-primary" onClick={() => void open(openTrial.id)}>Resume the trial in progress</button> : <button className="btn btn-primary" onClick={() => void start()} disabled={busy}>Start a trial</button>}</div></section>
        {err && <p className="text-bad" role="alert">{err}</p>}
        <section><h2 className="mb-1 font-semibold">History</h2>
          {hist.length === 0 ? <p className="text-muted">No trials yet.</p> : <table className="dt"><thead><tr><th>Started</th><th>Problem</th><th>Result by dimension</th><th /></tr></thead><tbody>{hist.map((h) => (
            <tr key={h.id} className="align-top"><td className="whitespace-nowrap text-muted">{fmtDate(h.startedAt)}</td><td>{h.title ?? (h.stage === 'abandoned' ? <span className="text-muted">abandoned</span> : <span className="text-muted">in progress (hidden)</span>)}</td>
              <td>{h.dimensions ? <span className="flex flex-wrap gap-1">{h.dimensions.map((d) => <span key={d.id} className={`chip ${BADGE[d.status].cls}`} title={`${d.name}: ${d.status}`}>{BADGE[d.status].icon} {d.name.split(' ')[0]}</span>)}</span> : '—'}</td>
              <td>{h.stage !== 'abandoned' && <button className="btn" onClick={() => void open(h.id)}>{h.finishedAt ? 'View feedback' : 'Resume'}</button>}</td></tr>))}</tbody></table>}</section>
      </div>
    );
  }

  // ---------------------------------------------------------------- feedback
  if (v.stage === 'done' && v.feedback) return <div className="mx-auto max-w-5xl space-y-3 p-4"><button className="btn" onClick={() => { setV(null); void loadHist(); }}>← All trials</button><h1 className="text-base font-semibold">Trial complete: {v.title}</h1><Feedback fb={v.feedback} /></div>;

  // ---------------------------------------------------------------- in progress
  const stage = v.stage; const coding = stage === 'implement' || stage === 'variation';
  const textBox = (rows: string, ph: string) => <textarea className={`input w-full ${rows}`} aria-label={ph} placeholder={ph} value={text} onChange={(e) => setText(e.target.value)} />;
  const next = (label: string, body: Record<string, unknown>, ok = true) => <button className="btn btn-primary" onClick={() => void submit(body)} disabled={busy || !ok}>{label}</button>;
  const locked: [string, string | null][] = [['Understanding', v.answers.understand], ['Constraints', v.answers.constraints ? `${v.answers.constraints.choice} — ${v.answers.constraints.text}` : null], ['Plan', v.answers.approach], ['Complexity', v.answers.complexity ? `time ${v.answers.complexity.time}, space ${v.answers.complexity.space}` : null], ['Justification', v.answers.justify]];

  return (
    <div className="mx-auto max-w-6xl space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2"><h1 className="text-base font-semibold">Wizard Trial</h1><span className="chip text-warn">no hints · no Coach · no Detective</span><span className="flex-1" /><button className="btn" onClick={() => { setV(null); void loadHist(); }}>Leave (keeps progress)</button><button className="btn" onClick={() => void abandon()}>Abandon</button></div>
      <ol className="flex flex-wrap gap-1" aria-label="Steps">{v.stages.map((s) => { const i = v.stages.indexOf(s), c = v.stages.indexOf(stage); return <li key={s} aria-current={s === stage ? 'step' : undefined} className={`chip ${s === stage ? 'border-accent text-accent' : i < c ? 'text-ok' : ''}`}>{i < c ? '✓ ' : ''}{LABEL[s]}</li>; })}</ol>
      {err && <p className="text-bad" role="alert">{err}</p>}

      <article className="space-y-2 rounded border border-line bg-panel p-3"><h2 className="font-semibold">The problem</h2><p className="whitespace-pre-wrap">{v.statement}</p><pre className="code">{v.signature}</pre></article>
      {locked.some(([, a]) => a) && <details className="rounded border border-line p-3"><summary className="cursor-pointer text-muted">Your earlier answers (locked)</summary><dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">{locked.filter(([, a]) => a).map(([k, a]) => <><dt key={k + 'k'} className="text-muted">{k}</dt><dd key={k + 'v'} className="whitespace-pre-wrap">{a}</dd></>)}</dl></details>}

      <section className="space-y-2 rounded border border-line bg-panel p-3" aria-label={LABEL[stage]}>
        <h2 className="font-semibold">{LABEL[stage]}</h2>
        {stage === 'understand' && <><p className="text-muted">In your own words: what goes in, what must come out, and what makes it non-trivial?</p>{textBox('h-24', 'Restate the problem')}{next('Next: constraints', { text }, text.trim().length >= 20)}</>}
        {stage === 'constraints' && <><p className="text-muted">{v.constraintsText}</p><p>What is the <b>slowest</b> running-time class that still fits?</p>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Running-time class">{v.complexityChoices.map((c) => <label key={c} className={`btn cursor-pointer ${choice === c ? 'border-accent text-accent' : ''}`}><input className="sr-only" type="radio" name="cls" checked={choice === c} onChange={() => setChoice(c)} /><span className="mono">{c}</span></label>)}</div>
          {textBox('h-16', 'Why? Estimate the number of operations for the largest input.')}{next('Next: plan', { choice, text }, !!choice && text.trim().length >= 10)}</>}
        {stage === 'approach' && <><p className="text-muted">Before writing code: what will you do, and why is it enough? Your plan is locked once you continue.</p>{textBox('h-28', 'Your approach')}{next('Lock the plan and start coding', { text }, text.trim().length >= 30)}</>}
        {stage === 'complexity' && <><p className="text-muted">State the time and space complexity of <i>your</i> solution (e.g. O(n log n), O(1)).</p>
          <div className="flex flex-wrap gap-2"><label className="flex flex-col text-muted">Time<input className="input mono w-40" value={tm} onChange={(e) => setTm(e.target.value)} placeholder="O(…)" /></label><label className="flex flex-col text-muted">Space<input className="input mono w-40" value={sp} onChange={(e) => setSp(e.target.value)} placeholder="O(…)" /></label></div>
          {next('Next: justify', { time: tm, space: sp }, !!tm.trim() && !!sp.trim())}</>}
        {stage === 'justify' && <><p className="text-muted">Justify your design: why this approach, what makes it correct, which input could break it, and what did you trade away?</p>{textBox('h-32', 'Your justification')}{next('Next: variation', { text }, text.trim().length >= 30)}</>}
        {stage === 'variation' && v.variation && <><div className="rounded border border-accent p-2"><b>Twist:</b> {v.variation.twist}</div><p className="whitespace-pre-wrap">{v.variation.statement}</p><pre className="code">{v.variation.signature}</pre>{textBox('h-20', 'How did you adapt your approach?')}</>}

        {coding && (
          <>
            <div className="flex items-center gap-2"><button className="btn btn-primary" onClick={() => void runCode()} disabled={running}>{running ? 'Running…' : '▶ Run all tests'}</button><span className="text-[11px] text-muted">{stage === 'variation' ? v.runs.variation : v.runs.implement} run(s). Code is saved as you type.</span></div>
            <div className="h-72 overflow-hidden rounded border border-line"><CodeEditor modelKey={`trial-${v.id}-${stage}`} language="typescript" value={code} settings={settings} markers={run?.diagnostics ?? []} onChange={onChange} onRun={() => void runCode()} onSubmit={() => void runCode()} onSave={flush} /></div>
            <div className="overflow-auto rounded border border-line"><ResultsPanel result={run} running={running ? 'run' : null} problem={fake} kind={null} testsAreLocal={run?.total ?? 0} /></div>
            {stage === 'implement' && next('Finish implementing', { action: 'finish' }, v.runs.implement > 0)}
            {stage === 'variation' && next('Finish the trial and see feedback', { action: 'finish', adapt: text }, v.runs.variation > 0 && text.trim().length >= 20)}
            {((stage === 'implement' && v.runs.implement === 0) || (stage === 'variation' && v.runs.variation === 0)) && <p className="text-[11px] text-muted">Run your code at least once to continue.</p>}
          </>
        )}
      </section>
    </div>
  );
}
