import { useMemo, useState } from 'react';
import { collapse, diffLines } from '../../../../shared/diff.ts';
import { ai } from '../lib/ai-api.ts';
import { CopyButton } from '../lib/markdown.tsx';

/** Side-by-side comparison of the learner's code with a suggested alternative. It never edits the learner's solution. */
export function ReviewCompare({ mine, alternative, problemId, language }: { mine: string; alternative: string; problemId?: number; language: string }) {
  const rows = useMemo(() => { try { return collapse(diffLines(mine, alternative), 2); } catch { return null; } }, [mine, alternative]);
  const [res, setRes] = useState<string>(''); const [busy, setBusy] = useState(false);
  const verify = async () => {
    if (problemId === undefined) return; setBusy(true); setRes('');
    try { const r = await ai.verifyAlternative({ problemId, code: alternative, language }); setRes(`${r.status.replaceAll('_', ' ')}: ${r.passed}/${r.total} local tests. ${r.note}`); } catch (e) { setRes((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <details className="my-2 rounded border border-line">
      <summary className="cursor-pointer px-2 py-1 font-semibold">Compare with the suggested alternative <span className="chip ml-1">not applied · not run</span></summary>
      <div className="space-y-1 p-2">
        <div className="grid gap-2 sm:grid-cols-2">
          <div><div className="text-[11px] uppercase text-muted">Yours (editor)</div><pre className="code max-h-56">{mine || '(empty)'}</pre></div>
          <div><div className="flex items-center justify-between text-[11px] uppercase text-muted">Alternative <CopyButton text={alternative} /></div><pre className="code max-h-56">{alternative}</pre></div>
        </div>
        {rows && <div className="max-h-48 overflow-auto rounded border border-line bg-bg p-1 mono text-[11px]" aria-label="Line differences">
          {rows.map((r, i) => r.type === 'skip' ? <div key={i} className="text-muted">… {r.count} unchanged lines</div> : <div key={i} className={r.type === 'add' ? 'text-ok' : r.type === 'del' ? 'text-bad' : 'text-muted'}>{r.type === 'add' ? '+ ' : r.type === 'del' ? '- ' : '  '}{r.text}</div>)}</div>}
        <div className="flex items-center gap-2">
          {problemId !== undefined && <button className="btn" disabled={busy} onClick={() => void verify()}>{busy ? 'Running…' : 'Check it with the local test runner'}</button>}
          <span className="text-[11px] text-muted">Your code is only changed if you copy this yourself.</span>
        </div>
        {res && <p role="status" className="text-[12px]">{res}</p>}
      </div>
    </details>
  );
}
