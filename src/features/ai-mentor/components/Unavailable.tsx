import type { AiStatus } from '../../../../shared/ai.ts';

/** Shown whenever the mentor cannot answer. States the real reason (from the runtime probe) and what to do; the rest of AlgoVault is unaffected. */
export function Unavailable({ status, error, onRecheck, compact = false }: { status: AiStatus | null; error?: string; onRecheck: () => void; compact?: boolean }) {
  if (!status) return <p className="p-2 text-muted" role="status">{error ? `Cannot check the local AI runtime: ${error}` : 'Checking the local AI runtime…'}</p>;
  if (status.phase === 'ready') return null;
  const showSetup = ['runtime-missing', 'runtime-stopped', 'runtime-unreachable', 'no-models'].includes(status.phase);
  return (
    <div role="status" className="space-y-1 rounded border border-line bg-panel2 p-2">
      <p><strong>AI Mentor unavailable.</strong> {status.message}</p>
      {status.runtime.error && !compact && <p className="mono text-[11px] text-muted">{status.runtime.error}</p>}
      <p className="text-[11px] text-muted">Everything else in AlgoVault works as usual. The Coach tab has offline, hand-written guidance for the problem.</p>
      {showSetup && !compact && <ol className="list-decimal space-y-0.5 pl-5 text-[12px]">{status.setup.map((s) => <li key={s}>{s}</li>)}</ol>}
      <div className="flex gap-2"><button className="btn" onClick={onRecheck}>Check again</button><a className="btn" href="#/mentor/settings">Open AI settings</a></div>
    </div>
  );
}
