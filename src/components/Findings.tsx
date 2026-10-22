import { useState } from 'react';
import type { Finding } from '../../shared/types.ts';
import { api } from '../lib/api.ts';

const CONF: Record<string, { label: string; cls: string; title: string }> = {
  certain: { label: 'certain', cls: 'text-ok', title: 'Directly observed in this run' },
  likely: { label: 'likely', cls: 'text-warn', title: 'A known pattern whose evidence is present in this run' },
  possible: { label: 'possible', cls: 'text-muted', title: 'Consistent with the data, but other explanations exist' },
};

function Card({ f, problemId }: { f: Finding; problemId: number }) {
  const [stage, setStage] = useState(0);
  const c = CONF[f.confidence]!;
  const advance = () => {
    const next = stage + 1;
    setStage(next);
    void api.learnEvent(next === 1 ? 'finding_hint' : 'finding_detail', problemId, { rule: f.rule, category: f.category }).catch(() => {});
  };
  return (
    <li className="space-y-1 border-b border-line p-2.5">
      <div className="flex items-start gap-2">
        <span className={`chip shrink-0 ${c.cls}`} title={c.title}>{f.kind === 'infrastructure' ? 'not your code' : c.label}</span>
        <p className="flex-1">{f.symptom}{f.line ? <span className="ml-1 text-muted">(line {f.line})</span> : null}</p>
      </div>
      {f.evidence.length > 0 && (
        <details className="text-[12px]"><summary className="cursor-pointer text-muted">Evidence</summary>
          <ul className="mono mt-1 space-y-0.5 text-muted">{f.evidence.map((e, i) => <li key={i} className="break-words">{e}</li>)}</ul></details>
      )}
      {stage >= 1 && <p className="rounded border border-line bg-bg p-2"><span className="text-accent">Ask yourself: </span>{f.hint}</p>}
      {stage >= 2 && <p className="rounded border border-line bg-bg p-2">{f.detail}</p>}
      {stage < 2 && f.kind !== 'infrastructure' && (
        <button className="btn" onClick={advance}>{stage === 0 ? 'Give me a hint' : 'Explain more'}</button>
      )}
      {f.kind === 'infrastructure' && <p className="rounded border border-line bg-bg p-2">{f.hint} {f.detail}</p>}
    </li>
  );
}

export function Findings({ findings, problemId }: { findings: Finding[]; problemId: number }) {
  if (!findings.length) return null;
  return (
    <section aria-label="Wrong Answer Detective" className="border-b border-line">
      <h3 className="px-3 pt-2 font-semibold">Detective</h3>
      <p className="px-3 pb-1 text-[11px] text-muted">Rule-based analysis of this run — no AI involved. Start with the symptom, then ask for a hint only if you need one. “possible” means a guess to check, not a diagnosis.</p>
      <ul>{findings.map((f) => <Card key={f.rule} f={f} problemId={problemId} />)}</ul>
    </section>
  );
}
