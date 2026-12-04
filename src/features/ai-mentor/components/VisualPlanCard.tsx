import { useMemo, useState } from 'react';
import type { VisualPlan } from '../../../../shared/ai.ts';
import { executeDsPlan } from '../../../../shared/visual-plan.ts';

/**
 * Renders a validated visualization plan. The mentor only proposed the plan; data-structure steps are produced by running the plan
 * on AlgoVault's own teaching implementations here, and trace/DP plans hand over to the existing Visualize tab and DP lab.
 */
export function VisualPlanCard({ plan, onTrace, canTrace }: { plan: VisualPlan; onTrace?: (testIndex: number) => void; canTrace: boolean }) {
  const steps = useMemo(() => (plan.kind === 'ds' ? executeDsPlan(plan) : []), [plan]);
  const [at, setAt] = useState(0);
  return (
    <div className="my-2 rounded border border-line bg-bg p-2" role="group" aria-label="Visualization plan">
      <div className="mb-1 flex items-center gap-2 text-[11px] text-muted"><span className="chip">drawn by AlgoVault’s engine</span>{plan.kind === 'ds' ? `${plan.structure} · ${steps.length} steps` : plan.kind === 'dp' ? `DP table: ${plan.problem}` : `trace of test ${plan.testIndex + 1}`}</div>
      {plan.kind === 'ds' && (
        <>
          <ol className="space-y-1">
            {steps.slice(0, at + 1).map((s, i) => (
              <li key={i} className={`rounded border px-2 py-1 ${i === at ? 'border-accent' : 'border-line'}`}>
                <div><span className="mono text-muted">{i + 1}.</span> <span className="mono">{s.op}({s.args.map((a) => JSON.stringify(a)).join(', ')})</span> → {s.message}</div>
                {plan.narration[i] && <p className="text-[11px] text-muted">{plan.narration[i]}</p>}
                {i === at && s.steps.length > 0 && <ul className="mono mt-0.5 list-disc pl-5 text-[11px] text-muted">{s.steps.slice(0, 12).map((x, k) => <li key={k}>{x}</li>)}</ul>}
              </li>
            ))}
          </ol>
          <div className="mt-1 flex gap-1">
            <button className="btn !py-0" disabled={at === 0} onClick={() => setAt(at - 1)}>◀ Back</button>
            <button className="btn !py-0" disabled={at >= steps.length - 1} onClick={() => setAt(at + 1)}>Step ▶</button>
            <button className="btn !py-0" disabled={at >= steps.length - 1} onClick={() => setAt(steps.length - 1)}>Show all</button>
            <a className="btn !py-0" href="#/structures">Open the Data Structure Playground</a>
          </div>
        </>
      )}
      {plan.kind === 'dp' && <div className="space-y-1"><ul className="list-disc pl-5">{plan.narration.map((n, i) => <li key={i}>{n}</li>)}</ul><a className="btn btn-primary !py-0" href={`#/recursion?dp=${plan.problem}`}>Open this DP table</a></div>}
      {plan.kind === 'trace' && <div className="space-y-1"><ul className="list-disc pl-5">{plan.narration.map((n, i) => <li key={i}>{n}</li>)}</ul>{canTrace ? <button className="btn btn-primary !py-0" onClick={() => onTrace?.(plan.testIndex)}>Trace my code on this test</button> : <p className="text-muted">Open this from a problem’s workspace to trace your code.</p>}</div>}
    </div>
  );
}
