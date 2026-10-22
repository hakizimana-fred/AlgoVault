import { randomBytes } from 'node:crypto';
import type { Diagnostic, Limits, ProblemSpec, TestCase } from '../../shared/types.ts';
import { DEFAULT_LIMITS } from '../../shared/types.ts';
import type { TraceEvent, TraceResult } from '../../shared/trace.ts';
import { instrument } from './instrument.ts';
import { detectIsolation, isolationLabel, runSandboxed } from '../exec/sandbox.ts';

export interface TraceRequest { code: string; spec: ProblemSpec; test: TestCase; limits?: Partial<Limits> }

/** Runs ONE test case with an instrumented copy of the learner's code, in the same sandbox as ordinary runs. */
export async function traceTest(req: TraceRequest): Promise<TraceResult> {
  const limits: Limits = { ...DEFAULT_LIMITS, ...req.limits };
  const inst = instrument(req.code);
  const base = { isolation: isolationLabel(detectIsolation()) };
  if (inst.failed) return { ok: false, status: 'COMPILE_ERROR', events: [], truncated: false, diagnostics: inst.diagnostics, message: 'Your code has syntax errors; fix them to trace it.', ...base };

  const nonce = randomBytes(12).toString('hex') + ':';
  let rec: { status?: string; actual?: unknown; expected?: unknown; error?: string; trace?: TraceEvent[]; traceTruncated?: boolean; stdout?: string } | undefined;
  let fatal: string | undefined;
  const diagnostics: Diagnostic[] = [];
  const outcome = await runSandboxed({
    stdin: JSON.stringify({ nonce, code: inst.js, spec: req.spec, tests: [req.test], limits, trace: true }),
    memoryMb: limits.memoryMb,
    wallMs: limits.perTestMs + 3000,
    maxOutputBytes: 6_000_000,
    onLine: (line) => {
      if (!line.startsWith(nonce)) return;
      try {
        const r = JSON.parse(line.slice(nonce.length)) as { t: string; message?: string } & NonNullable<typeof rec>;
        if (r.t === 'fatal') fatal = r.message; else if (r.t === 'test') rec = r;
      } catch { /* ignore malformed line */ }
    },
  });
  if (fatal) return { ok: false, status: 'RUNTIME_ERROR', events: [], truncated: false, diagnostics, message: fatal, ...base };
  if (!rec) {
    const why = outcome.wallTimedOut ? 'The traced run exceeded the time limit and was terminated before any result was reported.' : outcome.outputExceeded ? 'Trace output limit exceeded.' : `The sandbox ended without a result (exit ${outcome.exitCode}).`;
    return { ok: false, status: outcome.wallTimedOut ? 'TIME_LIMIT_EXCEEDED' : 'INTERNAL_ERROR', events: [], truncated: false, diagnostics, message: why, ...base };
  }
  return {
    ok: true, status: rec.status === 'passed' ? 'passed' : (rec.status ?? 'error'), events: rec.trace ?? [], truncated: !!rec.traceTruncated, diagnostics,
    actual: rec.actual, expected: rec.expected, error: rec.error, stdout: rec.stdout, ...base,
  };
}
