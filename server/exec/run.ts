import { randomBytes } from 'node:crypto';
import type { Diagnostic, Language, Limits, ProblemSpec, RunResult, RunStatus, TestCase, TestResult } from '../../shared/types.ts';
import { DEFAULT_LIMITS } from '../../shared/types.ts';
import { compileJavaScript, compileTypeScript } from './compile.ts';
import { detectIsolation, isolationLabel, pythonAvailable, runSandboxed } from './sandbox.ts';

export interface RunRequest {
  language: Language;
  code: string;
  spec: ProblemSpec;
  tests: TestCase[];
  limits?: Partial<Limits>;
  typeCheck?: boolean;
}

interface HarnessRecord {
  t: 'start' | 'test' | 'done' | 'fatal' | 'compile_error';
  index?: number;
  status?: TestResult['status'];
  actual?: unknown;
  expected?: unknown;
  error?: string;
  stdout?: string;
  durationMs?: number;
  message?: string;
  line?: number;
  column?: number;
}

function skeleton(tests: TestCase[]): TestResult[] {
  return tests.map((t, index) => ({ index, name: t.name, status: 'skipped' as const, input: t.input, expected: t.expected }));
}

export async function runTests(req: RunRequest): Promise<RunResult> {
  const started = Date.now();
  const limits: Limits = { ...DEFAULT_LIMITS, ...req.limits };
  const results = skeleton(req.tests);
  const base = { total: req.tests.length, results, wallMs: 0, isolation: isolationLabel(detectIsolation()) };
  const finish = (r: Omit<RunResult, 'wallMs' | 'isolation'> & { isolation?: string }): RunResult => ({
    ...r,
    isolation: r.isolation ?? base.isolation,
    wallMs: Date.now() - started,
  });

  const python = req.language === 'python';
  let compiled;
  if (python) {
    // Syntax is checked by the sandboxed interpreter itself; the source goes through unchanged.
    const avail = pythonAvailable();
    if (!avail.ok) return finish({ status: 'INTERNAL_ERROR', passed: 0, total: base.total, results, diagnostics: [], message: avail.reason });
    compiled = { js: req.code, diagnostics: [] as Diagnostic[], failed: false };
  } else {
    try {
      compiled = req.language === 'typescript' ? compileTypeScript(req.code, { typeCheck: req.typeCheck }) : compileJavaScript(req.code);
    } catch (e) {
      return finish({ status: 'INTERNAL_ERROR', passed: 0, total: base.total, results, diagnostics: [], message: `Compiler crashed: ${(e as Error).message}` });
    }
    if (compiled.failed) {
      return finish({ status: 'COMPILE_ERROR', passed: 0, total: base.total, results, diagnostics: compiled.diagnostics, message: 'Compilation failed' });
    }
  }

  const nonce = randomBytes(12).toString('hex') + ':';
  let fatal: string | undefined;
  let syntaxError: Diagnostic | undefined;
  let done = false;
  let stdout = '';
  const diagnostics: Diagnostic[] = [...compiled.diagnostics];

  const wallMs = Math.min(limits.totalMs + 2000, req.tests.length * limits.perTestMs + 3000);
  const outcome = await runSandboxed({
    runtime: python ? 'python' : 'node',
    stdin: JSON.stringify({ nonce, code: compiled.js, spec: req.spec, tests: req.tests, limits }),
    memoryMb: limits.memoryMb,
    wallMs,
    maxOutputBytes: Math.max(1, req.tests.length) * limits.outputKb * 1024 + 1_000_000,
    onLine: (line) => {
      if (!line.startsWith(nonce)) { stdout += line + '\n'; return; } // stray output not produced by the harness
      let rec: HarnessRecord;
      try { rec = JSON.parse(line.slice(nonce.length)) as HarnessRecord; } catch { return; }
      if (rec.t === 'fatal') fatal = rec.message;
      else if (rec.t === 'compile_error') syntaxError = { severity: 'error', line: rec.line ?? 1, column: rec.column ?? 1, message: rec.message ?? 'invalid syntax' };
      else if (rec.t === 'done') done = true;
      else if (rec.t === 'test' && rec.index !== undefined && results[rec.index]) {
        const r = results[rec.index]!;
        r.status = rec.status ?? 'error';
        r.actual = rec.actual;
        r.error = rec.error;
        r.stdout = rec.stdout;
        r.durationMs = rec.durationMs;
        if (rec.expected !== undefined) r.expected = rec.expected;
      }
    },
  });

  const passed = results.filter((r) => r.status === 'passed').length;
  const measured = results.filter((r) => r.durationMs !== undefined);
  const totalDurationMs = measured.length ? Math.round(measured.reduce((s, r) => s + (r.durationMs ?? 0), 0) * 1000) / 1000 : undefined;
  const common = { passed, total: base.total, results, diagnostics, totalDurationMs, isolation: outcome.isolation, stdout: stdout || undefined };

  if (syntaxError) return finish({ ...common, diagnostics: [...diagnostics, syntaxError], status: 'COMPILE_ERROR', message: 'Compilation failed' });
  if (fatal) return finish({ ...common, status: 'RUNTIME_ERROR', message: fatal });
  if (outcome.outputExceeded) return finish({ ...common, status: 'OUTPUT_LIMIT_EXCEEDED', message: 'Output limit exceeded; process terminated' });
  if (outcome.wallTimedOut) {
    markUnrun(results, 'timeout', 'Not finished: wall-clock limit reached');
    return finish({ ...common, passed, status: 'TIME_LIMIT_EXCEEDED', message: 'Execution timed out and was terminated' });
  }
  if (!done) {
    const heap = /heap out of memory|allocation failed|JavaScript heap|MemoryError|Cannot allocate memory/i.test(outcome.stderr);
    const cpu = outcome.signal === 'SIGXCPU' || outcome.signal === 'SIGKILL';
    markUnrun(results, 'error', heap ? 'Process ran out of memory' : 'Process terminated unexpectedly');
    if (heap) return finish({ ...common, status: 'MEMORY_LIMIT_EXCEEDED', message: `Memory limit exceeded (${limits.memoryMb} MB heap)` });
    if (cpu) return finish({ ...common, status: 'TIME_LIMIT_EXCEEDED', message: 'CPU limit exceeded; process killed' });
    return finish({ ...common, status: 'RUNTIME_ERROR', message: `Process exited unexpectedly (code ${outcome.exitCode}, signal ${outcome.signal}). ${outcome.stderr.trim().slice(0, 500)}` });
  }

  let status: RunStatus = 'ACCEPTED';
  if (python && results.some((r) => r.status === 'error' && r.error?.startsWith('MemoryError'))) status = 'MEMORY_LIMIT_EXCEEDED';
  else if (results.some((r) => r.status === 'timeout')) status = 'TIME_LIMIT_EXCEEDED';
  else if (results.some((r) => r.status === 'error')) status = 'RUNTIME_ERROR';
  else if (results.some((r) => r.status === 'failed')) status = 'WRONG_ANSWER';
  return finish({ ...common, status, message: status === 'MEMORY_LIMIT_EXCEEDED' ? `Memory limit exceeded (${limits.memoryMb} MB)` : undefined });
}

function markUnrun(results: TestResult[], status: TestResult['status'], error: string): void {
  for (const r of results) if (r.status === 'skipped') { r.status = status; r.error = error; }
}
