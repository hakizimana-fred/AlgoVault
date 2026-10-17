import { useEffect, useRef, useState } from 'react';
import { api, fmtDate, fmtMs, type Notes, type ProblemDetail, type SubmissionSummary } from '../lib/api.ts';
import { fmtVal } from './ResultsPanel.tsx';

export function DescriptionPanel({ d, onImportSaved }: { d: ProblemDetail; onImportSaved: () => void }) {
  const { problem: p, content } = d;
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(d.statement?.body ?? '');
  const [source, setSource] = useState(d.statement?.source ?? '');
  return (
    <div className="space-y-3 p-3">
      <header>
        <h1 className="text-base font-semibold">{p.id}. {p.title}</h1>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <span className={`diff-${p.difficulty} font-medium`}>{p.difficulty}</span>
          <span className="chip">{p.topic}</span>
          {p.patterns.map((x) => <span key={x} className="chip">{x}</span>)}
          {p.premium && <span className="chip" title="LeetCode Premium problem">premium</span>}
          {p.metadata === 'unverified' && <span className="chip text-warn" title="ID, title and difficulty were not cross-checked against an authorized index">metadata unverified</span>}
        </div>
      </header>
      {content ? (
        <>
          <section><h2 className="mb-1 font-semibold">Summary</h2><p>{content.summary}</p>
            <p className="mt-1 text-[11px] text-muted">Independently written summary, not the official statement.</p></section>
          {content.constraints && <section><h2 className="mb-1 font-semibold">Constraints</h2><ul className="list-disc pl-5">{content.constraints.map((c) => <li key={c}>{c}</li>)}</ul></section>}
          <section>
            <h2 className="mb-1 font-semibold">Examples</h2>
            {content.tests.slice(0, 2).map((t) => (
              <div key={t.index} className="mb-2 space-y-1">
                <div className="text-[11px] uppercase tracking-wide text-muted">{t.name ?? `Case ${t.index + 1}`}</div>
                <pre className="code">Input:    {fmtVal(t.input, 400)}{'\n'}Expected: {fmtVal(t.expected, 400)}</pre>
              </div>
            ))}
          </section>
          <section>
            <h2 className="mb-1 font-semibold">Signature</h2>
            <pre className="code">{content.spec.kind === 'design' ? `class ${content.spec.fn}` : `${content.spec.fn}(${content.spec.params.map((x) => `${x.name}: ${x.type}`).join(', ')}): ${content.spec.returns.type}`}</pre>
          </section>
        </>
      ) : <p className="text-warn">This problem has no local test suite yet, so it can&apos;t be run. The catalog entry is still tracked.</p>}

      <section>
        <h2 className="mb-1 font-semibold">Official statement</h2>
        {d.statement && !editing ? (
          <>
            <div className="whitespace-pre-wrap rounded border border-line bg-bg p-2">{d.statement.body}</div>
            <p className="mt-1 text-[11px] text-muted">Imported locally{d.statement.source ? ` from ${d.statement.source}` : ''} · {fmtDate(d.statement.updated_at)}</p>
          </>
        ) : null}
        {editing ? (
          <div className="space-y-1.5">
            <textarea className="input mono h-40" aria-label="Statement text" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Paste a problem statement you are authorized to keep (e.g. from your own LeetCode account)." />
            <input className="input w-full" aria-label="Statement source" value={source} onChange={(e) => setSource(e.target.value)} placeholder="Source (optional)" />
            <div className="flex gap-2">
              <button className="btn btn-primary" onClick={async () => { await api.saveStatement(p.id, body, source); setEditing(false); onImportSaved(); }}>Save locally</button>
              <button className="btn" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button className="btn" onClick={() => setEditing(true)}>{d.statement ? 'Edit imported statement' : 'Import statement'}</button>
            <a className="text-accent underline" href={p.url} target="_blank" rel="noreferrer noopener">Open on leetcode.com</a>
            <span className="text-[11px] text-muted">(needs internet)</span>
          </div>
        )}
      </section>
    </div>
  );
}

export function HintsPanel({ hints, revealed, onReveal }: { hints: string[]; revealed: number; onReveal: () => void }) {
  return (
    <div className="space-y-2 p-3">
      {hints.length === 0 && <p className="text-muted">No hints for this problem.</p>}
      {hints.slice(0, revealed).map((h, i) => <div key={i} className="rounded border border-line bg-panel2 p-2"><span className="text-muted">Hint {i + 1}.</span> {h}</div>)}
      {revealed < hints.length && <button className="btn" onClick={onReveal}>Reveal hint {revealed + 1} of {hints.length}</button>}
      {revealed > 0 && <p className="text-[11px] text-muted">Revealing a hint marks your next accepted submission as &ldquo;solved with hints&rdquo; (you can change that before submitting).</p>}
    </div>
  );
}

export function TestsPanel({ d, onRunOne, onRunCustom, disabled }: { d: ProblemDetail; onRunOne: (i: number) => void; onRunCustom: (input: unknown) => void; disabled: boolean }) {
  const [custom, setCustom] = useState('');
  const [err, setErr] = useState('');
  const tests = d.content?.tests ?? [];
  const isDesign = d.content?.spec.kind === 'design';
  const placeholder = isDesign ? '{"ops":["Cls","method"],"args":[[],[1]]}' : `[${(d.content?.spec.params ?? []).map((p) => `/* ${p.name} */`).join(', ')}]`;
  return (
    <div className="space-y-3 p-3">
      <section>
        <h3 className="mb-1 font-semibold">Local test cases ({tests.length})</h3>
        <ul className="space-y-1.5">
          {tests.map((t) => (
            <li key={t.index} className="rounded border border-line p-2">
              <div className="mb-1 flex items-center justify-between"><span className="font-medium">Case {t.index + 1}{t.name ? ` · ${t.name}` : ''}</span>
                <button className="btn" disabled={disabled} onClick={() => onRunOne(t.index)} aria-label={`Run case ${t.index + 1}`}>Run this case</button></div>
              <pre className="code">in:  {fmtVal(t.input, 300)}{'\n'}out: {fmtVal(t.expected, 300)}</pre>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3 className="mb-1 font-semibold">Custom input</h3>
        <p className="mb-1 text-muted">JSON {isDesign ? 'with ops/args' : 'array of arguments'}. Shows your output only; there is no expected value to compare.</p>
        <textarea className="input mono h-20" aria-label="Custom input JSON" value={custom} onChange={(e) => { setCustom(e.target.value); setErr(''); }} placeholder={placeholder} />
        {err && <p className="text-bad">{err}</p>}
        <button className="btn mt-1" disabled={disabled || !custom.trim()} onClick={() => { try { onRunCustom(JSON.parse(custom)); } catch (e) { setErr(`Invalid JSON: ${(e as Error).message}`); } }}>Run custom input</button>
      </section>
    </div>
  );
}

export function HistoryPanel({ items, onLoad, reload }: { items: SubmissionSummary[]; onLoad: (id: number) => void; reload: number }) {
  void reload;
  if (!items.length) return <p className="p-3 text-muted">No submissions yet.</p>;
  return (
    <table className="dt">
      <thead><tr><th>When</th><th>Type</th><th>Status</th><th>Tests</th><th>Time</th><th /></tr></thead>
      <tbody>
        {items.map((s) => (
          <tr key={s.id}>
            <td className="whitespace-nowrap">{fmtDate(s.createdAt)}</td>
            <td>{s.kind}{s.mode === 'review' ? ' (review)' : ''}{s.usedHints ? ' · hints' : ''}</td>
            <td className={s.status === 'ACCEPTED' ? 'text-ok' : 'text-bad'}>{s.status.replaceAll('_', ' ').toLowerCase()}</td>
            <td className="mono">{s.passed}/{s.total}</td>
            <td className="mono">{fmtMs(s.measuredMs)}</td>
            <td><button className="btn" onClick={() => onLoad(s.id)}>Load code</button></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const NOTE_LABELS: [keyof Omit<Notes, 'updatedAt'>, string][] = [
  ['initial_approach', 'Initial approach'], ['final_approach', 'Final approach'], ['insights', 'Key insights'], ['mistakes', 'Mistakes'],
  ['time_complexity', 'Time complexity'], ['space_complexity', 'Space complexity'], ['alternatives', 'Alternative solutions'],
];
export function NotesPanel({ problemId, notes }: { problemId: number; notes: Notes }) {
  const [vals, setVals] = useState(notes);
  const [state, setState] = useState<'saved' | 'saving' | 'error'>('saved');
  const timer = useRef<number>(0);
  const pending = useRef<Partial<Notes>>({});
  useEffect(() => { setVals(notes); pending.current = {}; }, [problemId]); // eslint-disable-line react-hooks/exhaustive-deps
  const flush = async () => {
    const p = pending.current; pending.current = {};
    if (!Object.keys(p).length) return;
    try { await api.saveNotes(problemId, p); setState('saved'); } catch { pending.current = { ...p, ...pending.current }; setState('error'); }
  };
  useEffect(() => () => { window.clearTimeout(timer.current); void flush(); }, [problemId]); // eslint-disable-line react-hooks/exhaustive-deps
  const change = (k: keyof Notes, v: string) => {
    setVals((x) => ({ ...x, [k]: v })); pending.current[k] = v as never; setState('saving');
    window.clearTimeout(timer.current); timer.current = window.setTimeout(() => void flush(), 600);
  };
  return (
    <div className="space-y-2 p-3">
      {NOTE_LABELS.map(([k, label]) => (
        <label key={k} className="block">
          <span className="text-[11px] uppercase tracking-wide text-muted">{label}</span>
          {k === 'time_complexity' || k === 'space_complexity'
            ? <input className="input mono w-full" value={vals[k]} onChange={(e) => change(k, e.target.value)} placeholder="e.g. O(n)" />
            : <textarea className="input h-16" value={vals[k]} onChange={(e) => change(k, e.target.value)} />}
        </label>
      ))}
      <p className="text-[11px] text-muted" role="status">{state === 'saved' ? 'Notes saved locally' : state === 'saving' ? 'Saving…' : 'Could not save notes. Retrying on next edit.'}</p>
    </div>
  );
}
