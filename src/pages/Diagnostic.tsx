import { useEffect, useState } from 'react';
import { api, type DiagQuestionView, type DiagResult } from '../lib/api.ts';

const STAGES = ['Programming foundations', 'Data structures', 'Algorithmic patterns', 'Advanced problem solving'];

export function Diagnostic() {
  const [qs, setQs] = useState<DiagQuestionView[]>([]);
  const [last, setLast] = useState<DiagResult | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<DiagResult | null>(null);
  const [retake, setRetake] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { api.diagnostic().then((d) => { setQs(d.questions); setLast(d.last); }).catch((e: Error) => setErr(e.message)); }, []);
  const done = Object.keys(answers).length;
  const submit = async () => { setErr(''); try { setResult(await api.submitDiagnostic(answers)); } catch (e) { setErr((e as Error).message); } };
  const shown = result ?? (!retake ? last : null);

  if (shown) {
    const byId = new Map(qs.map((q) => [q.id, q]));
    return (
      <div className="mx-auto max-w-3xl space-y-3 p-4">
        <h1 className="text-base font-semibold">Diagnostic result</h1>
        <p>You answered <b>{shown.correct} of {shown.total}</b> correctly.</p>
        <table className="w-full border-collapse text-[13px]"><tbody>{shown.perStage.map((s) => <tr key={s.stage}><td className="border-b border-line py-1">Stage {s.stage}: {STAGES[s.stage - 1]}</td><td className="mono border-b border-line text-right">{s.correct}/{s.total}</td></tr>)}</tbody></table>
        <div className="rounded border border-accent p-3"><b>Suggested starting point: stage {shown.startStage} — {STAGES[shown.startStage - 1]}.</b><p className="mt-1">{shown.advice}</p>
          <p className="mt-1 text-[11px] text-muted">This is a quick check, not a measurement of ability. Your real attempts quickly outweigh it, and it alone can never mark a skill above “Developing”.</p></div>
        <div className="flex gap-2"><a className="btn btn-primary" href="#/">Go to the dashboard</a><button className="btn" onClick={() => { setResult(null); setAnswers({}); setRetake(true); }}>Retake</button></div>
        <details><summary className="cursor-pointer font-semibold">Review the answers</summary>
          <ol className="mt-2 space-y-3">{shown.perQuestion.map((r, i) => { const q = byId.get(r.id); if (!q) return null; return (
            <li key={r.id} className="space-y-1"><p><span className={r.correct ? 'text-ok' : 'text-bad'}>{r.correct ? '✓' : '✗'}</span> {i + 1}. {q.question} <span className="chip ml-1">{q.skill}</span></p>
              {q.code && <pre className="code">{q.code}</pre>}
              <p className="text-muted">Your answer: {r.chosen >= 0 ? q.options[r.chosen] : 'I don’t know'} · Correct: <span className="text-fg">{q.options[r.answer]}</span></p><p>{r.explanation}</p></li>); })}</ol></details>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <h1 className="text-base font-semibold">Diagnostic</h1>
      <p className="text-muted">{qs.length} short questions on programming basics and algorithmic ideas. It tells AlgoVault where to start you. Nothing here is a grade: “I don’t know” is a perfectly good answer, and guessing only makes the suggestion less accurate. No tools needed; do not run the code.</p>
      <ol className="space-y-5">{qs.map((q, i) => (
        <li key={q.id} className="space-y-1.5"><p className="font-medium">{i + 1}. {q.question}</p>{q.code && <pre className="code">{q.code}</pre>}
          <div role="radiogroup" aria-label={`Question ${i + 1}`} className="flex flex-wrap gap-1.5">{[...q.options, 'I don’t know'].map((o, k) => { const v = k === q.options.length ? -1 : k; return <label key={o} className={`btn cursor-pointer ${answers[q.id] === v ? 'border-accent text-accent' : ''}`}><input className="sr-only" type="radio" name={q.id} checked={answers[q.id] === v} onChange={() => setAnswers({ ...answers, [q.id]: v })} />{o}</label>; })}</div></li>))}</ol>
      {err && <p className="text-bad" role="alert">{err}</p>}
      <div className="sticky bottom-0 flex items-center gap-3 border-t border-line bg-bg py-2"><button className="btn btn-primary" disabled={done < qs.length} onClick={() => void submit()}>See my result</button><span className="text-muted">{done} / {qs.length} answered</span></div>
    </div>
  );
}
