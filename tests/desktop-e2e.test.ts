import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Launches the REAL Electron app (a window appears briefly on your display), so it is opt-in:
//   ALGOVAULT_E2E_DESKTOP=1 pnpm vitest run tests/desktop-e2e.test.ts
const ROOT = resolve(__dirname, '..'); const ELECTRON = join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
const enabled = process.env.ALGOVAULT_E2E_DESKTOP === '1' && existsSync(ELECTRON) && !!process.env.DISPLAY;
const freePort = () => new Promise<number>((r) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => r(p)); }); });

describe.skipIf(!enabled)('desktop app (Electron)', () => {
  it('opens a window on the real UI, talks to its own local service, exposes no Node APIs to the page, and shuts the service down', async () => {
    const data = mkdtempSync(join(tmpdir(), 'algovault-e2e-')); const port = await freePort();
    try {
      const out: string[] = []; const err: string[] = [];
      const child = spawn(ELECTRON, [join(ROOT, 'desktop', 'main.cjs')], { env: { ...process.env, ALGOVAULT_DESKTOP_SMOKE: '1', ALGOVAULT_DATA_DIR: data, ALGOVAULT_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
      child.stdout.on('data', (c) => out.push(String(c))); child.stderr.on('data', (c) => err.push(String(c)));
      const code = await new Promise<number | null>((res) => { const t = setTimeout(() => { child.kill('SIGKILL'); res(-1); }, 60_000); child.on('exit', (c) => { clearTimeout(t); res(c); }); });
      const line = out.join('').split('\n').find((l) => l.startsWith('{') && l.includes('"ok"'));
      expect(line, `no result line.\nstdout: ${out.join('')}\nstderr: ${err.join('').slice(-1500)}`).toBeTruthy();
      const r = JSON.parse(line!);
      expect(code).toBe(0); expect(r.ok).toBe(true); expect(r.owned).toBe(true); expect(r.origin).toBe(`http://127.0.0.1:${port}/`);
      expect(r.title).toBe('AlgoVault'); expect(r.nav).toEqual(expect.arrayContaining(['Dashboard', 'Problems', 'Wizard Trials']));
      expect(r.api).toEqual({ app: 'AlgoVault', isolated: true }); expect(r.nodeLeak).toBe(false);
      // the service it started must be gone after quit
      await new Promise((res) => setTimeout(res, 500));
      await expect(fetch(`http://127.0.0.1:${port}/api/status`)).rejects.toThrow();
    } finally { rmSync(data, { recursive: true, force: true }); }
  }, 90_000);
});
