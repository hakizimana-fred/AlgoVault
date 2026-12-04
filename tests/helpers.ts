import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createApp } from '../server/app.ts';
import { seedCatalog } from '../server/core/catalog.ts';
import { openDatabase } from '../server/db/db.ts';

/** Starts a real API server on a free loopback port with a throw-away data directory. */
export async function startTestServer() {
  const dir = mkdtempSync(join(tmpdir(), 'algovault-t-')); process.env.ALGOVAULT_DATA_DIR = dir;
  const opened = openDatabase(); seedCatalog(opened.db);
  const port = await new Promise<number>((r) => { const s = createApp({ db: opened.db, dbPath: opened.path, port: 0 }); s.listen(0, '127.0.0.1', () => { const p = (s.address() as AddressInfo).port; s.close(() => r(p)); }); });
  const server: Server = createApp({ db: opened.db, dbPath: opened.path, port });
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}`;
  const api = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', 'X-AlgoVault': '1' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text(); let json: any; try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, json };
  };
  const stop = async () => { await new Promise<void>((r) => server.close(() => r())); opened.db.close(); rmSync(dir, { recursive: true, force: true }); };
  return { api, stop, db: opened.db, base };
}
