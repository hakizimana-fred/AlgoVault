import { useEffect, useRef, useState } from 'react';
import { go } from '../../../lib/useRoute.ts';
import { ai } from '../lib/ai-api.ts';
import { useAiStatus } from '../hooks/use-mentor-chat.ts';
import { Unavailable } from './Unavailable.tsx';

const KINDS: [string, string, string][] = [
  ['similar', 'Similar problem', 'Same core idea, different story'], ['easier', 'Slightly easier', 'Isolates the core idea'], ['harder', 'Harder variation', 'One extra twist'],
  ['weakness', 'Target a weakness', 'Describe it below'], ['combine', 'Combine two patterns', 'Name them below'], ['misconception', 'Expose a misconception', 'Describe it below'], ['derive', 'Derive a new approach', 'Unfamiliar shape'],
];

/** Requests a problem from the local model; only problems that survive validation (including running reference + brute force) are offered. */
export function ChallengeGenerator({ problemId }: { problemId?: number }) {
  const { status, error, refresh } = useAiStatus();
  const [kind, setKind] = useState('similar'); const [focus, setFocus] = useState('');
  const [busy, setBusy] = useState(false); const [out, setOut] = useState<{ reasons?: string[]; attempts?: number } | null>(null); const [err, setErr] = useState('');
  const [list, setList] = useState<Awaited<ReturnType<typeof ai.challenges>>>([]); const abort = useRef<AbortController | null>(null);
  const load = () => { void ai.challenges().then(setList).catch(() => {}); };
  useEffect(load, []);
  const generate = async () => {
    const ac = new AbortController(); abort.current = ac; setBusy(true); setOut(null); setErr('');
    try { const r = await ai.generate({ kind, problemId, focus }, ac.signal); if (r.challenge) go(`#/mentor/challenge/${r.challenge.id}`); else setOut({ reasons: r.reasons, attempts: r.attempts }); }
    catch (e) { if (!ac.signal.aborted) setErr((e as Error).message); } finally { setBusy(false); abort.current = null; load(); }
  };
  const ready = status?.phase === 'ready';
  return (
    <div className="space-y-3 p-3">
      <Unavailable status={status} error={error} onRecheck={() => void refresh()} compact />
      <section className="space-y-2 rounded border border-line bg-panel p-3">
        <h2 className="font-semibold">Generate a practice challenge{problemId ? ` based on problem ${problemId}` : ''}</h2>
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Kind of challenge">{KINDS.map(([id, label, hint]) => <button key={id} role="radio" aria-checked={kind === id} title={hint} className={`btn !py-0 ${kind === id ? 'border-accent text-accent' : ''}`} onClick={() => setKind(id)}>{label}</button>)}</div>
        <input className="input w-full" placeholder="Focus (optional): the weakness, patterns or misconception to target" value={focus} onChange={(e) => setFocus(e.target.value)} aria-label="Focus" />
        <div className="flex items-center gap-2"><button className="btn btn-primary" disabled={!ready || busy} onClick={() => void generate()}>{busy ? 'Generating and validating…' : 'Generate'}</button>{busy && <button className="btn" onClick={() => abort.current?.abort()}>Cancel</button>}</div>
        <p className="text-[11px] text-muted">The model writes the problem; AlgoVault then checks its structure, the stated constraints, and runs the model’s reference solution <em>and</em> an independent brute force on every test in the sandbox. A problem that fails any check is thrown away (up to two attempts). On a CPU-only machine this can take a few minutes.</p>
        {err && <p className="text-bad" role="alert">{err}</p>}
        {out && <div role="alert" className="rounded border border-warn p-2 text-[12px]"><p className="font-semibold text-warn">No valid problem was produced after {out.attempts} attempts, so nothing was added.</p><ul className="list-disc pl-5">{out.reasons?.map((r) => <li key={r}>{r}</li>)}</ul><p className="text-muted">Small models often struggle here. Try again, or choose a larger model in AI settings.</p></div>}
      </section>
      <section className="space-y-1"><h2 className="font-semibold">Your generated challenges</h2>
        {list.length === 0 ? <p className="text-muted">None yet.</p> : <ul className="space-y-1">{list.map((c) => <li key={c.id}><a className="flex gap-2 rounded border border-line px-2 py-1 hover:bg-panel2" href={`#/mentor/challenge/${c.id}`}><span className="flex-1">{c.title}</span><span className={`diff-${c.difficulty}`}>{c.difficulty}</span><span className="text-muted">{c.kind}</span>{c.solved && <span className="text-ok">✓ solved</span>}</a></li>)}</ul>}</section>
    </div>
  );
}
