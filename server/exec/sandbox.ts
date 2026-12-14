import { spawn, spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const HARNESS_PATH = join(HERE, 'harness.cjs');
export const PY_HARNESS_PATH = join(HERE, 'harness.py');
/** Inside the sandbox only /usr is visible, so the interpreter must live there. */
const PY_BIN = '/usr/bin/python3';

export type IsolationMode = 'bwrap' | 'node-permission';

export interface SandboxOptions {
  /** which harness to launch; JavaScript (default) or Python */
  runtime?: 'node' | 'python';
  stdin: string;
  memoryMb: number;
  /** wall-clock budget; the process tree is killed when exceeded */
  wallMs: number;
  /** cap on bytes read from the child's stdout/stderr */
  maxOutputBytes: number;
  /** invoked for every complete stdout line */
  onLine: (line: string) => void;
}

export interface SandboxOutcome {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  wallTimedOut: boolean;
  outputExceeded: boolean;
  stderr: string;
  isolation: string;
}

let detected: IsolationMode | undefined;

function haveBwrap(): boolean {
  const r = spawnSync('bwrap', ['--unshare-all', '--ro-bind', '/', '/', 'true'], { timeout: 5000 });
  return r.status === 0;
}

export function detectIsolation(): IsolationMode {
  if (process.env.ALGOVAULT_ISOLATION === 'node-permission') return 'node-permission';
  detected ??= haveBwrap() ? 'bwrap' : 'node-permission';
  return detected;
}

export function isolationLabel(mode: IsolationMode): string {
  return mode === 'bwrap'
    ? 'bubblewrap (no network, empty filesystem, PID/IPC namespaces, rlimits)'
    : 'node --permission (DEGRADED: no network isolation; install bubblewrap)';
}

/** Python is only ever run inside bubblewrap: the interpreter has no equivalent of `node --permission`. */
export function pythonAvailable(): { ok: boolean; reason?: string } {
  if (detectIsolation() !== 'bwrap') return { ok: false, reason: 'Python runs only inside the bubblewrap sandbox, which is not available here. Install bubblewrap (bwrap) to run Python.' };
  if (!existsSync(PY_BIN)) return { ok: false, reason: `Python 3 was not found at ${PY_BIN}. Install python3 to run Python solutions.` };
  return { ok: true };
}

function buildPythonCommand(memoryMb: number, cpuSeconds: number): { cmd: string; args: string[] } {
  // RLIMIT_AS counts the interpreter's own mappings too, so leave headroom beyond the learner's budget.
  const limits = ['prlimit', `--cpu=${cpuSeconds}`, `--as=${(memoryMb + 192) * 1024 * 1024}`, '--nofile=64', '--core=0', '--fsize=0', '--nproc=256', '--'];
  const args = [
    '--unshare-all', '--die-with-parent', '--new-session', '--clearenv',
    '--ro-bind', '/usr', '/usr',
    '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
    '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp',
    '--ro-bind', PY_HARNESS_PATH, '/sandbox/harness.py',
    '--chdir', '/tmp',
    '--setenv', 'PATH', '/usr/bin',
    ...limits, PY_BIN, '-I', '-S', '-B', '/sandbox/harness.py',
  ];
  if (existsSync('/etc/ld.so.cache')) args.splice(args.indexOf('--proc'), 0, '--ro-bind', '/etc/ld.so.cache', '/etc/ld.so.cache');
  return { cmd: 'bwrap', args };
}

function buildCommand(mode: IsolationMode, memoryMb: number, cpuSeconds: number): { cmd: string; args: string[] } {
  const node = realpathSync(process.execPath);
  const nodeFlags = [`--max-old-space-size=${memoryMb}`, '--max-semi-space-size=16', '--disable-proto=delete'];
  const limits = ['prlimit', `--cpu=${cpuSeconds}`, '--nofile=64', '--core=0', '--fsize=0', '--nproc=256', '--'];
  if (mode === 'bwrap') {
    const args = [
      '--unshare-all', '--die-with-parent', '--new-session', '--clearenv',
      '--ro-bind', '/usr', '/usr',
      '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
      '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp',
      '--ro-bind', node, '/sandbox/node',
      '--ro-bind', HARNESS_PATH, '/sandbox/harness.cjs',
      '--chdir', '/tmp',
      '--setenv', 'PATH', '/usr/bin',
      ...limits, '/sandbox/node', ...nodeFlags, '/sandbox/harness.cjs',
    ];
    if (existsSync('/etc/ld.so.cache')) args.splice(args.indexOf('--proc'), 0, '--ro-bind', '/etc/ld.so.cache', '/etc/ld.so.cache');
    return { cmd: 'bwrap', args };
  }
  return {
    cmd: node,
    args: [...nodeFlags, '--permission', `--allow-fs-read=${HARNESS_PATH}`, HARNESS_PATH],
  };
}

export function runSandboxed(opts: SandboxOptions): Promise<SandboxOutcome> {
  const mode = detectIsolation();
  const cpuSeconds = Math.max(1, Math.ceil(opts.wallMs / 1000) + 1);
  const { cmd, args } = opts.runtime === 'python' ? buildPythonCommand(opts.memoryMb, cpuSeconds) : buildCommand(mode, opts.memoryMb, cpuSeconds);
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'], env: { PATH: process.env.PATH ?? '/usr/bin' }, detached: true });
    let wallTimedOut = false;
    let outputExceeded = false;
    let bytes = 0;
    let stderr = '';
    let pending = '';
    const kill = () => {
      try { if (child.pid) process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
      try { child.kill('SIGKILL'); } catch { /* already gone */ }
    };
    const timer = setTimeout(() => { wallTimedOut = true; kill(); }, opts.wallMs);

    child.stdout.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > opts.maxOutputBytes) { outputExceeded = true; kill(); return; }
      pending += chunk.toString('utf8');
      let nl: number;
      while ((nl = pending.indexOf('\n')) >= 0) {
        opts.onLine(pending.slice(0, nl));
        pending = pending.slice(nl + 1);
      }
    });
    child.stderr.on('data', (chunk: Buffer) => { if (stderr.length < 8192) stderr += chunk.toString('utf8'); });
    child.stdin.on('error', () => { /* child exited early */ });
    child.stdin.end(opts.stdin);
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ exitCode: null, signal: null, wallTimedOut, outputExceeded, stderr: `Failed to start sandbox: ${e.message}`, isolation: isolationLabel(mode) });
    });
    child.on('close', (exitCode, signal) => {
      clearTimeout(timer);
      kill(); // make sure no stragglers remain in the process group
      if (pending) opts.onLine(pending);
      resolve({ exitCode, signal, wallTimedOut, outputExceeded, stderr, isolation: isolationLabel(mode) });
    });
  });
}
