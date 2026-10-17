import { useEffect, useState } from 'react';
import { api, fmtDate, fmtDuration, type Dashboard as D } from '../lib/api.ts';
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
  const [err, setErr] = useState('');
  useEffect(() => { api.dashboard().then(setD).catch((e: Error) => setErr(e.message)); }, []);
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
        <Stat label="Streak (days)" value={d.streak.current} hint={`Longest: ${d.streak.longest}. A day counts if you ran/submitted code or did a review.`} />
        <Stat label="Time on problems" value={fmtDuration(d.totalSeconds)} hint="Only active, focused time is counted" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded border border-line bg-panel p-3">
          <h2 className="mb-2 font-semibold">Recommended next</h2>
          {d.next ? (
            <div><a className="text-accent hover:underline" href={problemLink(d.next.problemId)}>{d.next.title}</a><div className="text-muted">{d.next.reason}</div>
              {!d.streak.activeToday && <div className="mt-1 text-muted">No activity yet today{d.streak.current ? ` — keep your ${d.streak.current}-day streak` : ''}.</div>}</div>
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
          <h2 className="p-3 pb-1 font-semibold">Weak topics</h2>
          {d.weakTopics.length === 0 ? <p className="p-3 pt-0 text-muted">Needs at least 3 submissions in a topic.</p> : (
            <table className="dt"><thead><tr><th>Topic</th><th className="text-right">Accept rate</th><th className="text-right">Hints</th></tr></thead><tbody>
              {d.weakTopics.map((w) => <tr key={w.topic}><td>{w.topic}</td><td className="mono text-right">{Math.round(w.acceptedRate * 100)}% <span className="text-muted">({w.submits})</span></td><td className="mono text-right">{w.hintSolves}</td></tr>)}
            </tbody></table>
          )}
        </section>
      </div>
    </div>
  );
}
