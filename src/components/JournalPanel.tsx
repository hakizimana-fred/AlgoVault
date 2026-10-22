import { useCallback, useEffect, useState } from 'react';
import { collapse, type DiffLine } from '../../shared/diff.ts';
import type { Assessment } from '../../shared/explain.ts';
import { call, fmtDate } from '../lib/api.ts';

interface Journal {
  problem: { id: number; title: string };
  notes: { initial_approach: string; final_approach: string; insights: string; mistakes: string; time_complexity: string; space_complexity: string; alternatives: string };
  coach: { maxLevel: number; answers: Record<string, string> };
  attempts: { id: number; at: string; kind: string; status: string; passed: number; total: number; usedHints: boolean; symptom: string | null }[];
  hints: { coachLevel: number; findingHints: number; findingDetails: number };
  solution: { id: number; at: string; language: string; code: string; usedHints: boolean } | null;
  explanations: { id: number; at: string; text: string; complete: boolean; assessment: Assessment }[];
}
interface Compare { a: { id: number; status: string; passed: number; total: number; at: string }; b: { id: number; status: string; passed: number; total: number; at: string }; diff: DiffLine[]; stats: { added: number; removed: number } }

function AssessmentView({ a }: { a: Assessment }) {
  return (
    <div className="space-y-1" role="status">
      <p className={a.complete ? 'font-semibold text-ok' : 'font-semibold text-warn'}>{a.complete ? 'You covered the key ideas.' : 'Some key ideas are missing, so a short review is recommended.'}</p>
      <ul>{a.checks.map((c) => <li key={c.id}><span className={c.ok ? 'text-ok' : c.required ? 'text-bad' : 'text-muted'}>{c.ok ? '✓' : c.required ? '✗' : '○'}</span> {c.label}{!c.ok && c.required && <span className="text-muted"> (needed)</span>}</li>)}</ul>
      {a.review.length > 0 && <div><div className="text-[11px] uppercase tracking-wide text-muted">Targeted review</div><ul className="list-disc pl-4">{a.review.map((r) => <li key={r.label}><a className="text-accent hover:underline" href={r.href}>{r.label}</a></li>)}</ul></div>}
      <p className="text-[11px] text-muted">{a.authored ? 'The checks for this problem were written for it.' : 'No problem-specific checklist exists yet, so only general checks apply.'} This is a keyword check: it looks for ideas, not for correct reasoning. Compare with the Coach reference answers.</p>
    </div>
  );
}

export function JournalPanel({ problemId, refresh, solved }: { problemId: number; refresh: number; solved: boolean }) {
  const [j, setJ] = useState<Journal | null>(null);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState<number[]>([]);
  const [cmp, setCmp] = useState<Compare | null>(null);
  const [text, setText] = useState('');
  const [res, setRes] = useState<Assessment | null>(null);
  const load = useCallback(() => call<Journal>('GET', `/api/problems/${problemId}/journal`).then(setJ).catch((e: Error) => setErr(e.message)), [problemId]);
  useEffect(() => { setCmp(null); setPick([]); setRes(null); void load(); }, [load, refresh]);
  if (err) return <p className="p-3 text-bad" role="alert">{err}</p>;
  if (!j) return <p className="p-3 text-muted">Loading…</p>;
  const toggle = (id: number) => { setCmp(null); setPick((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(-2))); };
  const compare = async () => { const [a, b] = [...pick].sort((x, y) => x - y); try { setCmp(await call<Compare>('GET', `/api/problems/${problemId}/compare?a=${a}&b=${b}`)); } catch (e) { setErr((e as Error).message); } };
  const explain = async () => { setErr(''); try { const r = await call<{ assessment: Assessment }>('POST', `/api/problems/${problemId}/explanation`, { text }); setRes(r.assessment); void load(); } catch (e) { setErr((e as Error).message); } };
  const n = j.notes; const brute = j.coach.answers.brute;

  return (
    <div className="space-y-4 p-3">
      <section>
        <h3 className="mb-1 font-semibold">Your thinking so far</h3>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
          <dt className="text-muted">Initial approach</dt><dd>{n.initial_approach || brute || <span className="text-muted">not written (Notes tab or Coach step 5)</span>}</dd>
          <dt className="text-muted">Alternatives</dt><dd>{n.alternatives || j.coach.answers.alternatives || <span className="text-muted">—</span>}</dd>
          <dt className="text-muted">Insights</dt><dd>{n.insights || <span className="text-muted">—</span>}</dd>
          <dt className="text-muted">Mistakes</dt><dd>{n.mistakes || <span className="text-muted">—</span>}</dd>
          <dt className="text-muted">Complexity</dt><dd className="mono">{n.time_complexity || '?'} time · {n.space_complexity || '?'} space</dd>
          <dt className="text-muted">Help used</dt><dd>Coach level {j.hints.coachLevel} · {j.hints.findingHints} Detective hint(s) · {j.hints.findingDetails} detailed explanation(s)</dd>
        </dl>
        <p className="mt-1 text-[11px] text-muted">Edit these on the Notes tab. Everything stays on this computer.</p>
      </section>

      <section>
        <h3 className="mb-1 font-semibold">Attempts ({j.attempts.length})</h3>
        {j.attempts.length === 0 ? <p className="text-muted">No submissions yet.</p> : (
          <>
            <ul className="divide-y divide-line rounded border border-line">{j.attempts.map((a) => (
              <li key={a.id} className="flex items-start gap-2 p-1.5"><input type="checkbox" aria-label={`Select attempt ${a.id} to compare`} checked={pick.includes(a.id)} onChange={() => toggle(a.id)} />
                <div className="flex-1"><span className={a.status === 'ACCEPTED' ? 'text-ok' : 'text-bad'}>{a.status.replaceAll('_', ' ').toLowerCase()}</span> <span className="mono text-muted">{a.passed}/{a.total}</span> <span className="text-muted">· {fmtDate(a.at)}{a.usedHints ? ' · with help' : ''}</span>
                  {a.symptom && <div className="text-muted">Detective: {a.symptom}</div>}</div></li>))}</ul>
            <div className="mt-1 flex items-center gap-2"><button className="btn" disabled={pick.length !== 2} onClick={() => void compare()}>Compare selected (2)</button><span className="text-[11px] text-muted">Tick two attempts to see what changed in the code.</span></div>
          </>
        )}
        {cmp && (
          <div className="mt-2 space-y-1">
            <p className="text-muted">#{cmp.a.id} ({cmp.a.status.toLowerCase().replaceAll('_', ' ')}, {cmp.a.passed}/{cmp.a.total}) → #{cmp.b.id} ({cmp.b.status.toLowerCase().replaceAll('_', ' ')}, {cmp.b.passed}/{cmp.b.total}): <span className="text-ok">+{cmp.stats.added}</span> <span className="text-bad">−{cmp.stats.removed}</span></p>
            <div className="mono overflow-auto rounded border border-line bg-bg text-[12px]" aria-label="Code difference">{collapse(cmp.diff, 2).map((l, i) => l.type === 'skip' ? <div key={i} className="px-2 text-muted">… {l.count} unchanged line(s)</div> : <div key={i} className={`whitespace-pre px-2 ${l.type === 'add' ? 'bg-[color-mix(in_srgb,var(--ok)_18%,transparent)]' : l.type === 'del' ? 'bg-[color-mix(in_srgb,var(--bad)_18%,transparent)]' : ''}`}><span className="select-none text-muted">{l.type === 'add' ? '+ ' : l.type === 'del' ? '− ' : '  '}</span>{l.text || ' '}</div>)}</div>
          </div>
        )}
      </section>

      {j.solution && <section><h3 className="mb-1 font-semibold">Final accepted solution</h3><p className="text-[11px] text-muted">{j.solution.language} · {fmtDate(j.solution.at)}{j.solution.usedHints ? ' · solved with help' : ' · solved independently'}</p><pre className="code max-h-56">{j.solution.code}</pre></section>}

      <section className="space-y-1.5">
        <h3 className="font-semibold">Explain why it works, in your own words</h3>
        {!solved && <p className="text-[11px] text-muted">Best done after you solve it, but you can write it any time.</p>}
        <textarea className="input h-28 w-full" aria-label="Why the algorithm works" value={text} onChange={(e) => setText(e.target.value)} placeholder="What does the algorithm do, why does that give the right answer, what does it cost, and which input could break it?" />
        <button className="btn btn-primary" onClick={() => void explain()} disabled={text.trim().length < 20}>Check my explanation</button>
        {res && <AssessmentView a={res} />}
        {j.explanations.length > 0 && <details><summary className="cursor-pointer text-muted">Earlier explanations ({j.explanations.length})</summary>
          <ul className="space-y-2 pt-1">{j.explanations.map((e) => <li key={e.id} className="rounded border border-line p-2"><div className="text-[11px] text-muted">{fmtDate(e.at)} · {e.complete ? 'covered the key ideas' : 'missing key ideas'}</div><p className="whitespace-pre-wrap">{e.text}</p></li>)}</ul></details>}
      </section>
    </div>
  );
}
