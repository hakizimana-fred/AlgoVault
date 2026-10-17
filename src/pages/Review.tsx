import { useEffect, useState } from 'react';
import { api, type ProblemSummary } from '../lib/api.ts';
import { problemLink } from '../lib/useRoute.ts';
import { localDate } from '../lib/dates.ts';

export function Review() {
  const [all, setAll] = useState<ProblemSummary[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api.problems().then(setAll).catch((e: Error) => setErr(e.message)); }, []);
  if (err) return <div className="p-4 text-bad" role="alert">{err}</div>;
  if (!all) return <div className="p-4 text-muted">Loading…</div>;
  const today = localDate();
  const scheduled = all.filter((p) => p.reviewDue).sort((a, b) => a.reviewDue!.localeCompare(b.reviewDue!));
  const due = scheduled.filter((p) => p.reviewDue! <= today);
  const later = scheduled.filter((p) => p.reviewDue! > today);
  const solvedNoReview = all.filter((p) => p.status.startsWith('solved') && !p.reviewDue);
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <h1 className="text-base font-semibold">Review</h1>
      <p className="text-muted">Reviews open the problem with a clean editor; your saved solution stays hidden until you ask for it. Rate how it went to schedule the next review.</p>
      <section className="rounded border border-line bg-panel">
        <h2 className="p-3 pb-1 font-semibold">Due now ({due.length})</h2>
        {due.length === 0 ? <p className="p-3 pt-0 text-muted">Nothing due. {later.length ? `Next review: ${later[0]!.title} on ${later[0]!.reviewDue}.` : 'Solve a problem to start building a review schedule.'}</p> : (
          <table className="dt"><tbody>{due.map((p) => (
            <tr key={p.id}><td className="mono text-muted">{p.id}</td><td>{p.title}</td><td className="text-muted">due {p.reviewDue}{p.reviewDue! < today ? ' (overdue)' : ''}</td>
              <td className="text-right">{p.hasTests ? <a className="btn btn-primary" href={problemLink(p.id, 'review')}>Start review</a> : <span className="text-muted">no tests</span>}</td></tr>
          ))}</tbody></table>
        )}
      </section>
      <section className="rounded border border-line bg-panel">
        <h2 className="p-3 pb-1 font-semibold">Upcoming ({later.length})</h2>
        {later.length === 0 ? <p className="p-3 pt-0 text-muted">None scheduled.</p> : (
          <table className="dt"><tbody>{later.map((p) => (
            <tr key={p.id}><td className="mono text-muted">{p.id}</td><td>{p.title}</td><td className="text-muted">{p.reviewDue}</td>
              <td className="text-right"><a className="btn" href={problemLink(p.id, 'review')}>Review early</a></td></tr>
          ))}</tbody></table>
        )}
      </section>
      {solvedNoReview.length > 0 && <p className="text-muted">{solvedNoReview.length} solved problem(s) are not in the schedule.</p>}
    </div>
  );
}
