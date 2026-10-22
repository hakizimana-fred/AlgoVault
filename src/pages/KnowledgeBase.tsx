import { useEffect, useState } from 'react';
import { call, fmtDate } from '../lib/api.ts';

interface Hit { problemId: number; title: string; kind: string; label: string; snippet: string }
interface Entry { problemId: number; title: string; topic: string; notes: number; explanations: number; coachAnswers: number; solved: boolean; lastTouched: string | null }
const KIND: Record<string, string> = { note: 'note', explanation: 'explanation', coach: 'coach answer' };

export function KnowledgeBase() {
  const [q, setQ] = useState(''); const [hits, setHits] = useState<Hit[] | null>(null); const [list, setList] = useState<Entry[]>([]); const [err, setErr] = useState('');
  useEffect(() => { call<Entry[]>('GET', '/api/kb').then(setList).catch((e: Error) => setErr(e.message)); }, []);
  useEffect(() => {
    if (!q.trim()) { setHits(null); return; }
    const t = window.setTimeout(() => { call<Hit[]>('GET', `/api/kb/search?q=${encodeURIComponent(q)}`).then(setHits).catch((e: Error) => setErr(e.message)); }, 200);
    return () => window.clearTimeout(t);
  }, [q]);
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <header><h1 className="text-base font-semibold">Notes &amp; knowledge base</h1>
        <p className="text-muted">Everything you have written while studying — notes, explanations, Coach answers — searchable, stored only on this computer.</p></header>
      <input className="input w-full" type="search" aria-label="Search your notes" placeholder="Search, e.g. “sliding window”, “off by one”, “complement”…" value={q} onChange={(e) => setQ(e.target.value)} />
      {err && <p className="text-bad" role="alert">{err}</p>}
      {hits && (hits.length === 0 ? <p className="text-muted">Nothing matches “{q}”.</p> : (
        <ul className="divide-y divide-line rounded border border-line" aria-label="Search results">{hits.map((h, i) => (
          <li key={i} className="space-y-0.5 p-2.5"><div className="flex items-center gap-2"><a className="text-accent hover:underline" href={`#/problem/${h.problemId}`}>{h.problemId}. {h.title}</a><span className="chip">{KIND[h.kind] ?? h.kind}</span><span className="text-muted">{h.label}</span></div><p className="text-muted">{h.snippet}</p></li>))}</ul>
      ))}
      {!hits && (
        <section><h2 className="mb-1 font-semibold">Problems you have written about</h2>
          {list.length === 0 ? <p className="text-muted">Nothing yet. Open a problem and use the Notes and Journal tabs; after solving, explain in your own words why the algorithm works.</p> : (
            <table className="dt"><thead><tr><th>Problem</th><th>Topic</th><th className="text-right">Notes</th><th className="text-right">Explanations</th><th className="text-right">Coach answers</th><th>Last note</th></tr></thead><tbody>
              {list.map((e) => <tr key={e.problemId}><td><a className="text-accent hover:underline" href={`#/problem/${e.problemId}`}>{e.problemId}. {e.title}</a>{e.solved && <span className="ml-1 text-ok" title="solved">✓</span>}</td><td className="text-muted">{e.topic}</td><td className="mono text-right">{e.notes}</td><td className="mono text-right">{e.explanations}</td><td className="mono text-right">{e.coachAnswers}</td><td className="text-muted">{e.lastTouched ? fmtDate(e.lastTouched) : '—'}</td></tr>)}</tbody></table>
          )}</section>
      )}
    </div>
  );
}
