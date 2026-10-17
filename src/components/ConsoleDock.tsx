import { useEffect, useRef, useState } from 'react';
import type { RunResult } from '../../shared/types.ts';
import { fmtMs } from '../lib/api.ts';

const KEY = 'av.console.height';

/** Console output of the last run (everything your code wrote with console.log/info/warn/error), grouped by test case. */
export function ConsoleDock({ result, running, open, onToggle, onClear }: { result: RunResult | null; running: 'run' | 'submit' | null; open: boolean; onToggle: () => void; onClear: () => void }) {
  const [height, setHeight] = useState(() => Number(localStorage.getItem(KEY)) || 160);
  const [drag, setDrag] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  const groups = (result?.results ?? []).filter((r) => r.stdout);
  const lines = groups.reduce((n, g) => n + (g.stdout!.match(/\n/g)?.length ?? 0), 0) + (result?.stdout ? 1 : 0);

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const bottom = body.current!.parentElement!.getBoundingClientRect().bottom;
      setHeight(Math.min(600, Math.max(60, bottom - e.clientY - 44)));
    };
    const up = () => { setDrag(false); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [drag]);
  useEffect(() => { localStorage.setItem(KEY, String(Math.round(height))); }, [height]);
  useEffect(() => { if (body.current) body.current.scrollTop = 0; }, [result]);

  return (
    <div className="shrink-0 border-t border-line bg-panel" style={drag ? { userSelect: 'none' } : undefined}>
      {open && <div role="separator" aria-orientation="horizontal" aria-label="Resize console" className="h-1 cursor-row-resize bg-line opacity-50 hover:bg-accent hover:opacity-100" onPointerDown={() => setDrag(true)} />}
      <div className="flex items-center gap-2 px-2 py-0.5">
        <button className="tab !py-0.5" aria-expanded={open} onClick={onToggle} title="Toggle console (Ctrl+`)">{open ? '▾' : '▸'} Console{lines ? <span className="chip ml-1.5">{lines}</span> : null}</button>
        <span className="text-[11px] text-muted">{running ? 'running…' : result ? 'output of the last run' : ''}</span>
        <span className="flex-1" />
        {open && <button className="btn !py-0 text-[11px]" onClick={onClear} disabled={!groups.length && !result?.stdout}>Clear</button>}
      </div>
      {open && (
        <div ref={body} className="mono overflow-auto border-t border-line px-2 py-1 text-xs" style={{ height }} role="log" aria-label="Console output" aria-live="polite">
          {!result && <p className="text-muted">console.log / info / warn / error output from your code appears here after Run or Submit. Each test case is shown separately.</p>}
          {result && groups.length === 0 && !result.stdout && <p className="text-muted">No console output in the last run ({result.total} test{result.total === 1 ? '' : 's'}).</p>}
          {groups.map((g) => (
            <div key={g.index} className="mb-1.5">
              <div className="text-[11px] text-muted">─ Case {g.index + 1}{g.name ? ` · ${g.name}` : ''} {g.durationMs !== undefined ? `· ${fmtMs(g.durationMs)}` : ''}</div>
              {g.stdout!.replace(/\n$/, '').split('\n').map((l, i) => (
                <div key={i} className={`whitespace-pre-wrap break-all ${l.startsWith('error: ') ? 'text-bad' : l.startsWith('warn: ') ? 'text-warn' : ''}`}>{l}</div>
              ))}
            </div>
          ))}
          {result?.stdout && <div className="mb-1.5"><div className="text-[11px] text-muted">─ Other process output</div><div className="whitespace-pre-wrap break-all">{result.stdout}</div></div>}
          {result && groups.some((g) => g.stdout!.includes('[output truncated]')) && <p className="text-warn">Output was truncated at the per-test limit (Settings → Execution limits).</p>}
        </div>
      )}
    </div>
  );
}
