import { useCallback, useEffect, useRef, useState } from 'react';
import { MIN_APPROACH_CHARS } from '../../../../shared/ai.ts';
import { ai, type HintStatus } from '../lib/ai-api.ts';

/** The seven-level ladder. Locks come from the same deterministic rules the service enforces; each lock says what unlocks it. */
export function HintLadder({ problemId, getCode, busy, refreshKey, onRequest }: { problemId: number; getCode: () => string; busy: boolean; refreshKey: number; onRequest: (level: number, confirm: boolean, approach: string) => void }) {
  const [st, setSt] = useState<HintStatus | null>(null);
  const [approach, setApproach] = useState(''); const [err, setErr] = useState('');
  const [confirming, setConfirming] = useState<number | null>(null);
  const saved = useRef('');
  const load = useCallback(async () => {
    try { const s = await ai.hintStatus(problemId, getCode()); setSt(s); if (!saved.current && s.state.approach) { saved.current = s.state.approach; setApproach(s.state.approach); } setErr(''); } catch (e) { setErr((e as Error).message); }
  }, [problemId, getCode]);
  useEffect(() => { saved.current = ''; setApproach(''); setConfirming(null); }, [problemId]);
  useEffect(() => { void load(); }, [load, refreshKey, busy]);

  if (err) return <p className="text-bad" role="alert">{err}</p>;
  if (!st) return <p className="text-muted">Loading hint state…</p>;
  const saveApproach = () => { if (approach !== saved.current) { saved.current = approach; void ai.hintPut(problemId, { approach }).then(() => load()).catch(() => {}); } };
  const approachOk = approach.trim().length >= MIN_APPROACH_CHARS;
  return (
    <section aria-label="Hint ladder" className="space-y-2 rounded border border-line p-2">
      <div className="flex flex-wrap items-center gap-2">
        <strong>Hint ladder</strong>
        <span className="chip" title="Hints delivered on this problem, and the highest rung reached. Recorded as evidence, not as a judgment.">{st.state.hintsRequested} hint{st.state.hintsRequested === 1 ? '' : 's'} · highest level {st.state.maxLevel}</span>
        <span className="flex-1" />
        <span className={`chip ${st.strictActive ? 'border-accent text-accent' : ''}`}>{st.strictActive ? 'Strict Learning Mode' : st.strictSetting ? 'Strict mode paused here' : 'Strict mode off'}</span>
        {st.strictSetting && <button className="btn !py-0 text-[11px]" onClick={() => void ai.hintPut(problemId, { strictPaused: st.strictActive }).then(() => load())}>{st.strictActive ? 'Pause for this problem' : 'Resume strict mode'}</button>}
      </div>
      {st.strictActive && <p className="text-[11px] text-muted">Strict mode raises help one rung at a time and asks you to try or explain first. Asking for help is never held against you; it is recorded so the app can pick the next problem well.</p>}
      <label className="block text-[11px] text-muted">Your approach so far, in your own words {approachOk ? <span className="text-ok">✓</span> : <span>(a couple of sentences; {MIN_APPROACH_CHARS}+ characters unlocks implementation help in strict mode)</span>}
        <textarea className="input mt-0.5 !font-sans" rows={2} value={approach} onChange={(e) => setApproach(e.target.value)} onBlur={saveApproach} placeholder="e.g. For each number I would check whether its complement was already seen…" />
      </label>
      <ol className="space-y-1">
        {st.levels.map((l) => {
          const locked = !l.decision.ok; const used = l.level <= st.state.maxLevel && l.level !== 7;
          return (
            <li key={l.level} className={`rounded border px-2 py-1 ${locked ? 'border-line opacity-80' : 'border-line'}`}>
              <div className="flex items-center gap-2">
                <span className="mono w-4 text-muted">{l.level}</span>
                <span className="flex-1"><strong>{l.name}</strong>{used && <span className="ml-1 text-ok" title="already used">✓</span>}<span className="block text-[11px] text-muted">{l.blurb}</span></span>
                {confirming === l.level
                  ? <span className="flex gap-1"><button className="btn btn-primary !py-0" disabled={busy} onClick={() => { setConfirming(null); onRequest(l.level, true, approach); }}>Yes, show it</button><button className="btn !py-0" onClick={() => setConfirming(null)}>Not yet</button></span>
                  : <button className="btn !py-0" disabled={busy || locked} aria-disabled={busy || locked} aria-label={`Hint level ${l.level}: ${l.name}`} onClick={() => (l.decision.ok && l.decision.needsConfirm ? setConfirming(l.level) : onRequest(l.level, false, approach))}>{locked ? 'Locked' : used ? 'Again' : 'Ask'}</button>}
              </div>
              {locked && !l.decision.ok && <p className="mt-0.5 text-[11px] text-muted">{l.decision.reason} <span className="text-fg">{l.decision.next}</span></p>}
              {confirming === l.level && <p className="mt-0.5 text-[11px] text-warn">This goes beyond a hint into the solution. Totally fine if you want it; it will be recorded so similar problems can be suggested afterwards.</p>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
