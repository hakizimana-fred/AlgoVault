import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Launches the REAL Electron app through desktop/launch.cjs (a window appears briefly on your display), so it is opt-in:
//   ALGOVAULT_E2E_DESKTOP=1 pnpm vitest run tests/desktop-e2e.test.ts
const ROOT = resolve(__dirname, '..'); const ELECTRON = join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const enabled = process.env.ALGOVAULT_E2E_DESKTOP === '1' && existsSync(ELECTRON) && !!process.env.DISPLAY;
const freePort = () => new Promise<number>((r) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => r(p)); }); });

async function launch(extraEnv: Record<string, string> = {}) {
  const data = mkdtempSync(join(tmpdir(), 'algovault-e2e-')); const port = await freePort();
  const out: string[] = []; const err: string[] = [];
  const child = spawn(process.execPath, [join(ROOT, 'desktop', 'launch.cjs')], { env: { ...process.env, ALGOVAULT_DESKTOP_SMOKE: '1', ALGOVAULT_DATA_DIR: data, ALGOVAULT_PORT: String(port), ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (c) => out.push(String(c))); child.stderr.on('data', (c) => err.push(String(c)));
  const code = await new Promise<number | null>((res) => { const t = setTimeout(() => { child.kill('SIGKILL'); res(-1); }, 70_000); child.on('exit', (c) => { clearTimeout(t); res(c); }); });
  await new Promise((res) => setTimeout(res, 500));
  const alive = await fetch(`http://127.0.0.1:${port}/api/status`).then(() => true, () => false);
  rmSync(data, { recursive: true, force: true });
  const line = out.join('').split('\n').find((l) => l.startsWith('{') && l.includes('"ok"'));
  return { code, port, alive, stdout: out.join(''), stderr: err.join(''), result: line ? JSON.parse(line) : null };
}

describe.skipIf(!enabled)('desktop app (Electron)', () => {
  it('opens a window on the real UI, talks to its own local service, exposes no Node APIs to the page, and shuts the service down', async () => {
    const r = await launch();
    expect(r.result, `no result.\nstdout: ${r.stdout}\nstderr: ${r.stderr.slice(-1500)}`).toBeTruthy();
    expect(r.code).toBe(0); expect(r.result.ok).toBe(true); expect(r.result.owned).toBe(true); expect(r.result.origin).toBe(`http://127.0.0.1:${r.port}/`);
    expect(r.result.title).toBe('AlgoVault'); expect(r.result.nav).toEqual(expect.arrayContaining(['Dashboard', 'Problems', 'Wizard Trials']));
    expect(r.result.api).toEqual({ app: 'AlgoVault', isolated: true }); expect(r.result.nodeLeak).toBe(false);
    expect(r.alive).toBe(false); // the service it started is gone after quit
  }, 120_000);

  it('survives a system where Chromium cannot create its sandbox (the Ubuntu 24.04 failure): retries once with --no-sandbox and works', async () => {
    // --disable-namespace-sandbox forces Chromium onto the setuid helper, which is not configured: the same abort as on such systems
    const r = await launch({ ALGOVAULT_ELECTRON_ARGS: '--disable-namespace-sandbox' });
    expect(r.stderr).toContain('Retrying without the Chromium sandbox');
    expect(r.result, `no result.\nstdout: ${r.stdout}\nstderr: ${r.stderr.slice(-1500)}`).toBeTruthy();
    expect(r.code).toBe(0); expect(r.result.ok).toBe(true); expect(r.result.noSandbox).toBe(true); expect(r.result.title).toBe('AlgoVault'); expect(r.result.api.isolated).toBe(true); expect(r.alive).toBe(false);
  }, 120_000);
});
