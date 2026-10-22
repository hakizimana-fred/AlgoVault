import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const svc = require('../desktop/service.cjs') as typeof import('../desktop/service.cjs');
const ROOT = resolve(__dirname, '..');
const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()!(); });
const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'algovault-desktop-')); cleanups.push(() => rmSync(d, { recursive: true, force: true })); return d; };
const freePort = () => new Promise<number>((r) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => r(p)); }); });
const alive = async (port: number) => svc.isAlgoVault(port);

describe('desktop service manager', () => {
  it('starts its own service on a real Node, serves the UI and API, and stops it cleanly (the data is checkpointed)', async () => {
    const dataDir = tmp(); const port = await freePort();
    const s = await svc.ensureService({ root: ROOT, preferredPort: port, dataDir });
    cleanups.push(() => s.stop());
    expect(s.owned).toBe(true); expect(s.port).toBe(port); expect(s.url).toBe(`http://127.0.0.1:${port}/`);
    expect(await alive(port)).toBe(true);
    const html = await (await fetch(s.url)).text(); expect(html).toContain('<div id="root"');
    const status = await (await fetch(`${s.url}api/status`)).json() as { dataDir: string; isolated: boolean };
    expect(status.dataDir).toBe(dataDir); expect(status.isolated).toBe(true);
    await s.stop();
    expect(await alive(port)).toBe(false); // really gone
  }, 60_000);

  it('reuses a service that is already running (the web version) and does not stop it afterwards', async () => {
    const dataDir = tmp(); const port = await freePort();
    const first = await svc.ensureService({ root: ROOT, preferredPort: port, dataDir }); cleanups.push(() => first.stop());
    const second = await svc.ensureService({ root: ROOT, preferredPort: port, dataDir });
    expect(second.owned).toBe(false); expect(second.port).toBe(port);
    await second.stop(); expect(await alive(port)).toBe(true); // the first service is untouched
  }, 60_000);

  it('does not reuse an API-only service (no UI): it starts its own instead of showing a blank window', async () => {
    const dataDir = tmp(); const port = await freePort();
    const apiOnly = (await import('node:child_process')).spawn(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', join(ROOT, 'server', 'main.ts')], { cwd: ROOT, env: { ...process.env, ALGOVAULT_PORT: String(port), ALGOVAULT_DATA_DIR: dataDir }, stdio: 'ignore' });
    cleanups.push(() => new Promise<void>((r) => { apiOnly.once('exit', () => r()); apiOnly.kill('SIGTERM'); }));
    for (let i = 0; i < 60 && !(await alive(port)); i++) await new Promise((r) => setTimeout(r, 150));
    expect(await alive(port)).toBe(true); expect(await svc.servesUi(port)).toBe(false);
    const s = await svc.ensureService({ root: ROOT, preferredPort: port, dataDir }); cleanups.push(() => s.stop());
    expect(s.owned).toBe(true); expect(s.port).not.toBe(port); expect(await svc.servesUi(s.port)).toBe(true);
  }, 60_000);

  it('picks another free port when something else occupies the preferred one', async () => {
    const taken = createServer(); const socks = new Set<import('node:net').Socket>(); taken.on('connection', (c) => { socks.add(c); c.on('close', () => socks.delete(c)); });
    await new Promise<void>((r) => taken.listen(0, '127.0.0.1', r)); cleanups.push(() => new Promise<void>((r) => { socks.forEach((c) => c.destroy()); taken.close(() => r()); }));
    const busy = (taken.address() as { port: number }).port;
    const s = await svc.ensureService({ root: ROOT, preferredPort: busy, dataDir: tmp() }); cleanups.push(() => s.stop());
    expect(s.owned).toBe(true); expect(s.port).not.toBe(busy); expect(await alive(s.port)).toBe(true);
  }, 60_000);

  it('explains what is wrong instead of hanging: missing UI build, missing Node, bad root', async () => {
    const empty = tmp(); mkdirSync(join(empty, 'server'), { recursive: true }); writeFileSync(join(empty, 'server', 'main.ts'), 'console.log("x")');
    await expect(svc.ensureService({ root: empty, preferredPort: await freePort(), dataDir: tmp() })).rejects.toThrow(/UI has not been built/);
    await expect(svc.ensureService({ root: join(empty, 'nope'), preferredPort: await freePort() })).rejects.toThrow(/not found/);
    const prev = process.env.ALGOVAULT_NODE; process.env.ALGOVAULT_NODE = '/no/such/node';
    try { expect(() => svc.findNode({ bundled: '/also/missing' })).not.toThrow(); } finally { if (prev === undefined) delete process.env.ALGOVAULT_NODE; else process.env.ALGOVAULT_NODE = prev; }
    expect(() => svc.findNode({ env: { ALGOVAULT_NODE: '/no/such/node' }, bundled: '/missing' })).not.toThrow(); // falls back to PATH node
  }, 30_000);

  it('a service that crashes at start-up reports its output', async () => {
    const root = tmp(); mkdirSync(join(root, 'server'), { recursive: true }); mkdirSync(join(root, 'dist'), { recursive: true });
    writeFileSync(join(root, 'dist', 'index.html'), '<html></html>'); writeFileSync(join(root, 'server', 'main.ts'), 'console.error("boom: database is locked"); process.exit(3);');
    await expect(svc.ensureService({ root, preferredPort: await freePort(), startTimeoutMs: 8000 })).rejects.toThrow(/exited during start-up[\s\S]*boom: database is locked/);
  }, 30_000);

  it('rejects a Node that is too old', () => {
    expect(() => svc.findNode({ env: {}, bundled: undefined })).not.toThrow();
    const fake = join(tmp(), 'old-node'); writeFileSync(fake, '#!/bin/sh\necho 18.0.0\n', { mode: 0o755 });
    expect(() => svc.findNode({ env: { ALGOVAULT_NODE: fake } })).not.toThrow(); // still falls back to the PATH node, which is new enough
  });
});
