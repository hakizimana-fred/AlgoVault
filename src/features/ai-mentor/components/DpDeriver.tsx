import { useEffect, useRef, useState } from 'react';
import { DP_PROBLEMS } from '../../../../shared/dp.ts';
import { ai } from '../lib/ai-api.ts';

export const DP_FIELDS: { id: string; label: string; hint: string }[] = [
  { id: 'substructure', label: 'Optimal substructure & overlapping subproblems', hint: 'How does the answer for the whole problem use answers to smaller ones? Which subproblems repeat?' },
  { id: 'state', label: 'State', hint: 'What does dp[...] mean, exactly? What does each index stand for?' },
  { id: 'transition', label: 'Transitions & recurrence', hint: 'What choices exist at a state, and how do they combine the smaller states?' },
  { id: 'base', label: 'Base cases', hint: 'Which states can be answered directly?' },
  { id: 'order', label: 'Evaluation order', hint: 'In what order must states be computed so every dependency is ready?' },
  { id: 'answer', label: 'Where the answer lives', hint: 'Which state holds the final answer?' },
  { id: 'complexity', label: 'Time & space, and a memory optimization', hint: 'How many states, work per state? Can you keep fewer rows?' },
];

/** The "Derive DP State" workflow: the learner fills each component; the mentor gives feedback on what was written (never fills it in). */
export function DpDeriver({ draftKey, busy, labId, onLab, onSubmit }: { draftKey: string; busy: boolean; labId: string; onLab: (id: string) => void; onSubmit: (message: string) => void }) {
  const [f, setF] = useState<Record<string, string>>({}); const timer = useRef(0);
  useEffect(() => { let dead = false; setF({}); void ai.dpDraftGet(draftKey).then((d) => { if (!dead) setF(d); }).catch(() => {}); return () => { dead = true; }; }, [draftKey]);
  const set = (id: string, v: string) => { const n = { ...f, [id]: v }; setF(n); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => void ai.dpDraftPut(draftKey, n).catch(() => {}), 600); };
  const filled = DP_FIELDS.filter((d) => (f[d.id] ?? '').trim()).length;
  const ask = (only?: string) => {
    const parts = DP_FIELDS.filter((d) => (only ? d.id === only : (f[d.id] ?? '').trim())).map((d) => `### ${d.label}\n${(f[d.id] ?? '').trim() || '(left blank)'}`);
    onSubmit(`Here is my DP derivation${only ? ` for one part` : ''}. Give feedback per section: what is right, what is missing or wrong (with a small counter-example if wrong). Do not fill in sections I left blank, ask me a question about them instead.\n\n${parts.join('\n\n')}`);
  };
  return (
    <section aria-label="Derive DP state" className="space-y-2 rounded border border-line p-2">
      <div className="flex flex-wrap items-center gap-2"><strong>Derive DP state</strong>
        <label className="flex items-center gap-1 text-[11px] text-muted">Practice problem <select className="input" value={labId} onChange={(e) => onLab(e.target.value)}><option value="">(this problem / my own)</option>{DP_PROBLEMS.map((p) => p()).map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
        <span className="flex-1" /><span className="chip">{filled}/{DP_FIELDS.length} written</span></div>
      {labId && <p className="text-[12px] text-muted">{DP_PROBLEMS.map((p) => p()).find((p) => p.id === labId)?.statement}</p>}
      {DP_FIELDS.map((d) => (
        <label key={d.id} className="block"><span className="font-medium">{d.label}</span> <span className="text-[11px] text-muted">{d.hint}</span>
          <textarea className="input mt-0.5 !font-sans" rows={2} value={f[d.id] ?? ''} onChange={(e) => set(d.id, e.target.value)} />
          <button type="button" className="btn mt-0.5 !py-0 text-[11px]" disabled={busy || !(f[d.id] ?? '').trim()} onClick={() => ask(d.id)}>Check this part</button></label>
      ))}
      <div className="flex items-center gap-2"><button className="btn btn-primary" disabled={busy || filled === 0} onClick={() => ask()}>Get feedback on everything I wrote</button><span className="text-[11px] text-muted">Feedback is the mentor’s judgement, not verified by running code.</span></div>
    </section>
  );
}
