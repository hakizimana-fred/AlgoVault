import { useEffect, useRef, useState } from 'react';
import type { Finding, RunResult, TestResult } from '../../shared/types.ts';
import { Findings } from './Findings.tsx';
import { fmtMs, type ProblemSummary } from '../lib/api.ts';
import { ExplanationBody, useCaseExplanation, type CaseWorkspace } from '../features/ai-mentor/components/CaseExplain.tsx';

export interface CaseExplainer { problemId: number; getWorkspace: () => CaseWorkspace }
const HOVER_MS = 600;

export const fmtVal = (v: unknown, max = 2000): string => {
  if (v === undefined) return 'undefined';
  let s: string;
  try { s = typeof v === 'string' && !v.startsWith('[') && !v.startsWith('{') ? JSON.stringify(v) : JSON.stringify(v); } catch { s = String(v); }
  return s.length > max ? `${s.slice(0, max)}… (${s.length} chars)` : s;
};

const STATUS_TEXT: Record<string, { label: string; cls: string }> = {
  ACCEPTED: { label: 'ACCEPTED', cls: 'text-ok' }, WRONG_ANSWER: { label: 'WRONG ANSWER', cls: 'text-bad' }, RUNTIME_ERROR: { label: 'RUNTIME ERROR', cls: 'text-bad' },
  COMPILE_ERROR: { label: 'COMPILE ERROR', cls: 'text-bad' }, TIME_LIMIT_EXCEEDED: { label: 'TIME LIMIT EXCEEDED', cls: 'text-warn' },
  MEMORY_LIMIT_EXCEEDED: { label: 'MEMORY LIMIT EXCEEDED', cls: 'text-warn' }, OUTPUT_LIMIT_EXCEEDED: { label: 'OUTPUT LIMIT EXCEEDED', cls: 'text-warn' }, INTERNAL_ERROR: { label: 'INTERNAL ERROR', cls: 'text-bad' },
};
const T_ICON: Record<string, { icon: string; cls: string; label: string }> = {
  passed: { icon: '✓', cls: 'text-ok', label: 'passed' }, failed: { icon: '✗', cls: 'text-bad', label: 'failed' }, error: { icon: '!', cls: 'text-bad', label: 'runtime error' },
  timeout: { icon: '⏱', cls: 'text-warn', label: 'timeout' }, skipped: { icon: '–', cls: 'text-muted', label: 'not run' }, ran: { icon: '▸', cls: 'text-accent', label: 'ran' },
};

function Row({ r, defaultOpen, explainer }: { r: TestResult; defaultOpen: boolean; explainer?: CaseExplainer }) {
  const [open, setOpen] = useState(defaultOpen);
  const [peek, setPeek] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const t = T_ICON[r.status]!;
  const bad = r.status === 'failed' || r.status === 'error' || r.status === 'timeout';
  const canExplain = !!explainer && bad;
  const ex = useCaseExplanation(explainer?.problemId ?? 0, { index: r.index, name: r.name, status: r.status, input: fmtVal(r.input), expected: fmtVal(r.expected), actual: r.actual !== undefined ? fmtVal(r.actual) : undefined, error: r.error }, explainer?.getWorkspace ?? (() => ({ code: '', language: 'typescript' })));
  useEffect(() => () => clearTimeout(timer.current), []);
  // Hovering or focusing a failing case for a moment asks the mentor; leaving closes the popup but keeps the answer.
  const enter = () => { if (!canExplain) return; clearTimeout(timer.current); timer.current = setTimeout(() => { ex.start(); setPeek(true); }, HOVER_MS); };
  const leave = () => { clearTimeout(timer.current); setPeek(false); };
  return (
    <li className="relative border-b border-line" onMouseEnter={enter} onMouseLeave={leave} onFocus={enter} onBlur={leave}>
      <button className="flex w-full items-center gap-2 px-2 py-1 text-left hover:bg-panel2" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={`w-4 text-center font-bold ${t.cls}`} aria-hidden>{t.icon}</span>
        <span className="sr-only">{t.label}</span>
        <span className="flex-1 truncate">Case {r.index + 1}{r.name ? ` · ${r.name}` : ''}</span>
        <span className="mono text-muted">{r.durationMs !== undefined ? fmtMs(r.durationMs) : ''}</span>
        <span className="text-muted" aria-hidden>{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="space-y-1.5 px-2 pb-2 pl-8 fade">
          <Field label="Input" value={fmtVal(r.input)} />
          {r.status !== 'ran' && <Field label="Expected" value={fmtVal(r.expected)} />}
          {r.actual !== undefined && <Field label={r.status === 'ran' ? 'Output' : 'Actual'} value={fmtVal(r.actual)} tone={r.status === 'failed' ? 'bad' : undefined} />}
          {r.error && <Field label={r.status === 'failed' ? 'Reason' : 'Error'} value={r.error} tone="bad" />}
          {r.stdout && <Field label="Stdout" value={r.stdout} />}
          {canExplain && !peek && ex.state && <div className="rounded border border-line bg-panel2 p-2"><ExplanationBody state={ex.state} /></div>}
          {canExplain && !ex.state && <button className="btn" onClick={() => { ex.start(); setPeek(true); }}>Explain why this fails</button>}
        </div>
      )}
      {canExplain && peek && (
        <div className="absolute left-8 right-2 top-full z-20 max-h-72 overflow-auto rounded border border-accent bg-panel p-2 text-[12px] shadow-lg" role="tooltip" aria-label={`Why case ${r.index + 1} fails`}>
          <ExplanationBody state={ex.state} />
        </div>
      )}
    </li>
  );
}
function Field({ label, value, tone }: { label: string; value: string; tone?: 'bad' }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wide text-muted">{label}</div>
      <pre className={`code ${tone === 'bad' ? 'text-bad' : ''}`}>{value}</pre>
    </div>
  );
}

export function ResultsPanel({ result, running, problem, kind, testsAreLocal, findings = [], explainer }: { explainer?: CaseExplainer; result: RunResult | null; running: 'run' | 'submit' | null; problem: ProblemSummary; kind: 'run' | 'submit' | null; testsAreLocal: number; findings?: Finding[] }) {
  if (running) return <div className="p-3 text-muted" role="status">{running === 'submit' ? 'Submitting' : 'Running'} in sandbox…</div>;
  if (!result) {
    return (
      <div className="space-y-2 p-3 text-muted">
        <p>No results yet.</p>
        <p><span className="kbd">Ctrl</span>+<span className="kbd">Enter</span> runs the tests. <span className="kbd">Ctrl</span>+<span className="kbd">Shift</span>+<span className="kbd">Enter</span> submits.</p>
        <p>Your code runs locally in an isolated process. Nothing leaves this computer.</p>
      </div>
    );
  }
  const st = STATUS_TEXT[result.status] ?? { label: result.status, cls: '' };
  const errs = result.diagnostics.filter((d) => d.severity === 'error');
  const warns = result.diagnostics.filter((d) => d.severity === 'warning');
  const firstBad = result.results.findIndex((r) => r.status !== 'passed' && r.status !== 'skipped');
  return (
    <div className="text-[13px]" aria-live="polite">
      <div className="border-b border-line p-3">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
          <dt className="text-muted">Problem</dt><dd>{problem.id > 0 ? `${problem.id}. ` : ''}{problem.title}</dd>
          <dt className="text-muted">Status</dt><dd className={`font-semibold ${st.cls}`}>{st.label}{kind === 'run' ? <span className="chip ml-2 align-middle">run · not recorded as a solve</span> : null}</dd>
          <dt className="text-muted">Tests passed</dt><dd className="mono">{result.passed}/{result.total}</dd>
          <dt className="text-muted">Execution time</dt>
          <dd className="mono">{result.totalDurationMs !== undefined ? `${fmtMs(result.totalDurationMs)}` : 'not available'}
            <span className="ml-2 font-sans text-muted">{result.totalDurationMs !== undefined ? 'sum of measured per-test timings' : ''}</span></dd>
          <dt className="text-muted">Wall time</dt><dd className="mono">{result.wallMs} ms <span className="font-sans text-muted">(incl. compile + sandbox start-up)</span></dd>
        </dl>
        {result.message && <p className="mt-2 text-warn">{result.message}</p>}
        {result.status === 'ACCEPTED' && kind === 'submit' && (
          <p className="mt-2 text-muted">Passed the {testsAreLocal} locally-authored tests. This is not LeetCode&apos;s hidden test suite; edge cases you haven&apos;t considered may remain.</p>
        )}
      </div>
      {errs.length > 0 && (
        <section className="border-b border-line p-3" aria-label="Compilation diagnostics">
          <h3 className="mb-1 font-semibold text-bad">Diagnostics ({errs.length})</h3>
          <ul className="space-y-0.5 mono text-xs">{errs.map((d, i) => <li key={i}><span className="text-muted">{d.line}:{d.column}</span> {d.message}</li>)}</ul>
        </section>
      )}
      {warns.length > 0 && <p className="border-b border-line p-3 text-warn">{warns.length} type-checker warning(s)</p>}
      <Findings key={`${result.wallMs}-${findings.map((f) => f.rule).join()}`} findings={findings} problemId={problem.id} />
      <ul>{result.results.map((r) => <Row key={`${result.wallMs}-${r.index}-${r.status}`} r={r} explainer={explainer} defaultOpen={r.index === firstBad || result.results.length === 1} />)}</ul>
      {result.stdout && <div className="p-3"><Field label="Process output" value={result.stdout} /></div>}
      <p className="p-3 text-[11px] text-muted">Isolation: {result.isolation}</p>
    </div>
  );
}
