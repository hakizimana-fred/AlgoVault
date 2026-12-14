import { useEffect, useMemo, useRef, useState } from 'react';
import { LANGUAGES, LANGUAGE_LABEL, LANGUAGE_SHORT, TOPICS, type Language } from '../../shared/types.ts';
import { api, fmtDuration, type ProblemSummary } from '../lib/api.ts';
import { problemLink } from '../lib/useRoute.ts';
import { localDate } from '../lib/dates.ts';

const STATUS_LABEL: Record<string, string> = { unseen: 'Not started', attempted: 'Attempted', solved_independent: 'Solved', solved_hints: 'Solved (hints)' };
const STATUS_ICON: Record<string, string> = { unseen: '○', attempted: '◐', solved_independent: '●', solved_hints: '◉' };

export function Library() {
  const [all, setAll] = useState<ProblemSummary[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [topic, setTopic] = useState('');
  const [diff, setDiff] = useState('');
  const [status, setStatus] = useState('');
  const [review, setReview] = useState('');
  const [lang, setLang] = useState('');
  const [marked, setMarked] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => { api.problems().then(setAll).catch((e: Error) => setErr(e.message)); }, []);
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') { e.preventDefault(); search.current?.focus(); } };
    window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f);
  }, []);
  const today = localDate();
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (all ?? []).filter((p) => {
      if (needle && !(p.title.toLowerCase().includes(needle) || String(p.id) === needle.replace('#', '') || String(p.id).startsWith(needle.replace('#', '')) && /^#?\d+$/.test(needle))) return false;
      if (topic && p.topic !== topic) return false;
      if (diff && p.difficulty !== diff) return false;
      if (status === 'solved' && !p.status.startsWith('solved')) return false;
      if (status === 'unsolved' && p.status.startsWith('solved')) return false;
      if (status && !['solved', 'unsolved'].includes(status) && p.status !== status) return false;
      if (review === 'due' && !(p.reviewDue && p.reviewDue <= today)) return false;
      if (review === 'scheduled' && !p.reviewDue) return false;
      if (review === 'none' && p.reviewDue) return false;
      if (lang === 'py-todo' && !(p.solvedIn.length > 0 && !p.solvedIn.includes('python'))) return false;
      if (lang && lang !== 'py-todo' && !p.solvedIn.includes(lang as Language)) return false;
      if (marked && !p.bookmarked) return false;
      return true;
    });
  }, [all, q, topic, diff, status, review, lang, marked, today]);
  if (err) return <div className="p-4 text-bad" role="alert">{err}</div>;
  if (!all) return <div className="p-4 text-muted">Loading…</div>;
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-2">
        <input ref={search} className="input w-56" placeholder="Search title or ID  ( / )" aria-label="Search problems" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" aria-label="Topic" value={topic} onChange={(e) => setTopic(e.target.value)}><option value="">All topics</option>{TOPICS.map((t) => <option key={t}>{t}</option>)}</select>
        <select className="input" aria-label="Difficulty" value={diff} onChange={(e) => setDiff(e.target.value)}><option value="">Any difficulty</option><option>Easy</option><option>Medium</option><option>Hard</option></select>
        <select className="input" aria-label="Completion status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option><option value="unseen">Not started</option><option value="attempted">Attempted</option><option value="unsolved">Unsolved</option><option value="solved">Solved</option><option value="solved_independent">Solved independently</option><option value="solved_hints">Solved with hints</option></select>
        <select className="input" aria-label="Review status" value={review} onChange={(e) => setReview(e.target.value)}><option value="">Any review state</option><option value="due">Review due</option><option value="scheduled">In review schedule</option><option value="none">Not scheduled</option></select>
        <select className="input" aria-label="Language solved in" value={lang} onChange={(e) => setLang(e.target.value)}><option value="">Any language</option><option value="py-todo">Solved, but not in Python yet</option>{LANGUAGES.map((l) => <option key={l} value={l}>Solved in {LANGUAGE_LABEL[l]}</option>)}</select>
        <label className="flex items-center gap-1"><input type="checkbox" checked={marked} onChange={(e) => setMarked(e.target.checked)} />Bookmarked</label>
        <span className="ml-auto text-muted">{rows.length} of {all.length}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto bg-panel">
        <table className="dt">
          <thead><tr><th style={{ width: 28 }} /><th style={{ width: 56 }}>ID</th><th>Title</th><th>Topic</th><th>Difficulty</th><th className="text-right">Submits</th><th className="text-right">Time</th><th>Solved in</th><th>Review</th><th>Tests</th></tr></thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td title={STATUS_LABEL[p.status]} aria-label={STATUS_LABEL[p.status]} className={p.status.startsWith('solved') ? 'text-ok' : p.status === 'attempted' ? 'text-warn' : 'text-muted'}>{STATUS_ICON[p.status]}</td>
                <td className="mono text-muted">{p.id}</td>
                <td><a className="text-fg hover:text-accent hover:underline" href={problemLink(p.id)}>{p.title}</a>{p.bookmarked ? <span className="ml-1 text-warn" aria-label="bookmarked">★</span> : null}{p.premium ? <span className="chip ml-2">premium</span> : null}</td>
                <td className="text-muted">{p.topic}</td>
                <td className={`diff-${p.difficulty}`}>{p.difficulty}</td>
                <td className="mono text-right">{p.submits || ''}</td>
                <td className="mono text-right text-muted">{p.secondsSpent ? fmtDuration(p.secondsSpent) : ''}</td>
                <td className="mono text-[11px]">{p.solvedIn.map((x) => <span key={x} className="mr-1 text-ok" title={LANGUAGE_LABEL[x]}>{LANGUAGE_SHORT[x]}</span>)}</td>
                <td className={p.reviewDue && p.reviewDue <= today ? 'text-warn' : 'text-muted'}>{p.reviewDue ? (p.reviewDue <= today ? 'due' : p.reviewDue) : ''}</td>
                <td className={p.hasTests ? 'text-ok' : 'text-muted'}>{p.hasTests ? '✓' : '—'}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={10} className="p-4 text-center text-muted">No problems match these filters.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
