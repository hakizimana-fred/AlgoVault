import { useEffect, useState } from 'react';
import { api, fmtDate, fmtDuration, type Dashboard as D, type LearningSummary } from '../lib/api.ts';
import { problemLink } from '../lib/useRoute.ts';

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="border-r border-line px-4 py-2 last:border-r-0" title={hint}>
      <div className="mono text-lg leading-tight">{value}</div>
      <div className="text-[11px] uppercase tracking-wide text-muted">{label}</div>
    </div>
  );
}

export function Dashboard() {
  const [d, setD] = useState<D | null>(null);
  const [L, setL] = useState<LearningSummary | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api.dashboard().then(setD).catch((e: Error) => setErr(e.message)); api.learning().then(setL).catch(() => {}); }, []);
  if (err) return <div className="p-4 text-bad" role="alert">{err}</div>;
  if (!d) return <div className="p-4 text-muted">Loading…</div>;
  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-base font-semibold">Dashboard</h1>
        <span className="text-[11px] text-muted">{d.withTests} of {d.total} problems have a local test suite and can be run</span>
      </div>
      <div className="flex flex-wrap rounded border border-line bg-panel" role="group" aria-label="Summary statistics">
        <Stat label="Problems" value={d.total} />
        <Stat label="Attempted" value={d.attempted} />
        <Stat label="Solved (unique)" value={d.solvedUnique} hint="Each problem counts once" />
        <Stat label="Independent" value={d.solvedIndependent} />
        <Stat label="With hints" value={d.solvedHints} />
        <Stat label="Reviews due" value={d.reviewsDue} />
        {d.languages && <Stat label="In Python" value={`${d.languages.counts.python} / ${d.solvedUnique}`} hint={`Problems solved in Python out of all solved. ${d.languages.pythonTodo} solved elsewhere still need a Python solution.`} />}
        <Stat label="Streak (days)" value={d.streak.current} hint={`Longest: ${d.streak.longest}. A day counts if you ran/submitted code or did a review.`} />
        <Stat label="Time on problems" value={fmtDuration(d.totalSeconds)} hint="Only active, focused time is counted" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded border border-line bg-panel p-3">
          <h2 className="mb-2 font-semibold">Recommended next</h2>
          {L && L.recommendations.length > 0 ? (
            <div className="space-y-2">
              <div><a className="text-accent hover:underline" href={L.recommendations[0]!.href}>{L.recommendations[0]!.title}</a>
                <p className="text-muted">{L.recommendations[0]!.reason}</p>
                {L.recommendations[0]!.evidence.length > 0 && <details className="text-[12px]"><summary className="cursor-pointer text-muted">Why</summary><ul className="list-disc pl-4 text-muted">{L.recommendations[0]!.evidence.map((e) => <li key={e}>{e}</li>)}</ul></details>}</div>
              {L.recommendations.length > 1 && <div className="border-t border-line pt-2"><div className="text-[11px] uppercase tracking-wide text-muted">Also</div><ul className="space-y-1">{L.recommendations.slice(1, 4).map((r) => <li key={r.href}><a className="text-accent hover:underline" href={r.href}>{r.title}</a><span className="text-muted"> — {r.reason.length > 110 ? r.reason.slice(0, 108) + '…' : r.reason}</span></li>)}</ul></div>}
              {!d.streak.activeToday && <div className="text-muted">No activity yet today{d.streak.current ? ` — keep your ${d.streak.current}-day streak` : ''}.</div>}
            </div>
          ) : d.next ? (
            <div><a className="text-accent hover:underline" href={problemLink(d.next.problemId)}>{d.next.title}</a><div className="text-muted">{d.next.reason}</div></div>
          ) : <p className="text-muted">Nothing to recommend — no runnable unsolved problems.</p>}
        </section>
        <section className="rounded border border-line bg-panel lg:col-span-2">
          <h2 className="p-3 pb-1 font-semibold">Recent activity</h2>
          {d.recent.length === 0 ? <p className="p-3 pt-0 text-muted">No submissions yet. Open a problem from the library to begin.</p> : (
            <table className="dt"><tbody>
              {d.recent.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap text-muted">{fmtDate(r.createdAt)}</td>
                  <td><a className="text-accent hover:underline" href={problemLink(r.problemId)}>{r.title}</a></td>
                  <td>{r.kind}</td><td className={r.status === 'ACCEPTED' ? 'text-ok' : 'text-bad'}>{r.status.replaceAll('_', ' ').toLowerCase()}</td><td className="mono">{r.passed}/{r.total}</td>
                </tr>
              ))}
            </tbody></table>
          )}
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded border border-line bg-panel lg:col-span-2">
          <h2 className="p-3 pb-1 font-semibold">Progress by topic</h2>
          <table className="dt">
            <thead><tr><th>Topic</th><th style={{ width: '40%' }}>Solved</th><th className="text-right">Solved</th><th className="text-right">Attempted</th><th className="text-right">Total</th></tr></thead>
            <tbody>
              {d.topics.map((t) => (
                <tr key={t.topic}>
                  <td>{t.topic}</td>
                  <td><div className="h-2 rounded-sm bg-panel2" role="img" aria-label={`${t.solved} of ${t.total} solved, ${t.independent} independently`}>
                    <div className="relative h-2 rounded-sm bg-accent/40" style={{ width: `${(t.solved / t.total) * 100}%` }}><div className="h-2 rounded-sm bg-accent" style={{ width: t.solved ? `${(t.independent / t.solved) * 100}%` : 0 }} /></div></div></td>
                  <td className="mono text-right">{t.solved}</td><td className="mono text-right">{t.attempted}</td><td className="mono text-right text-muted">{t.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="p-3 pt-1 text-[11px] text-muted">Solid bar = solved independently; lighter = solved with hints.</p>
        </section>
        <section className="rounded border border-line bg-panel">
          <h2 className="p-3 pb-1 font-semibold">Needs practice</h2>
          {!L || L.weaknesses.length === 0 ? <p className="p-3 pt-0 text-muted">Nothing is flagged. Findings appear only when your attempts show a repeated problem; skills you have not tried are never called weak.</p> : (
            <ul className="divide-y divide-line">{L.weaknesses.slice(0, 6).map((w) => (
              <li key={w.id} className="space-y-0.5 p-3 pt-2"><div className="flex items-center gap-2"><span className={`chip ${w.kind === 'demonstrated' ? 'text-bad' : 'text-muted'}`}>{w.kind === 'demonstrated' ? 'demonstrated' : 'not enough evidence yet'}</span><b>{w.title}</b></div>
                {w.evidence.map((e) => <p key={e} className="text-muted">{e}</p>)}<p>{w.advice}</p>{w.action && <a className="text-accent hover:underline" href={w.action.href}>{w.action.label}</a>}</li>))}</ul>
          )}
        </section>
      </div>

      {L && (
        <section className="rounded border border-line bg-panel">
          <div className="flex flex-wrap items-baseline justify-between gap-2 p-3 pb-1"><h2 className="font-semibold">Skills</h2>
            <span className="text-[11px] text-muted">Current stage: {L.stage.n} · {L.stage.name}{L.stage.missing.length ? ` (next: ${L.stage.missing.join(', ')})` : ''}{!L.diagnosticTaken && <> · <a className="text-accent hover:underline" href="#/diagnostic">take the diagnostic</a></>}</span></div>
          <table className="dt"><thead><tr><th>Skill</th><th>State</th><th>Confidence</th><th>Why</th><th>To progress</th></tr></thead><tbody>
            {L.skills.map((k) => (
              <tr key={k.skill} className="align-top"><td>{k.skill}</td><td className={k.state === 'Mastered' || k.state === 'Proficient' ? 'text-ok' : k.state === 'Unknown' ? 'text-muted' : ''}>{k.state}</td><td className="text-muted">{k.confidence}</td>
                <td className="text-muted">{k.because.length ? <details><summary className="cursor-pointer">{k.because[0]!.slice(0, 70)}{k.because[0]!.length > 70 ? '…' : ''}</summary><ul className="list-disc pl-4">{k.because.map((b) => <li key={b}>{b}</li>)}</ul></details> : 'no evidence yet'}</td><td className="text-muted">{k.next}</td></tr>))}
          </tbody></table>
          <p className="p-3 pt-1 text-[11px] text-muted">Computed from your submissions (independent vs. with hints), reviews, complexity work and the diagnostic. Solving a problem is not the same as mastering a skill: Mastered needs independent Medium/Hard solves and a successful review. “Unknown” means no evidence, not weakness.</p>
        </section>
      )}
      {L && L.strengths.length > 0 && <section className="rounded border border-line bg-panel p-3"><h2 className="mb-1 font-semibold">Demonstrated strengths</h2><ul className="list-disc pl-5">{L.strengths.map((x) => <li key={x.skill}><b>{x.skill}</b> — {x.state.toLowerCase()}. <span className="text-muted">{x.why}</span></li>)}</ul></section>}
    </div>
  );
}
