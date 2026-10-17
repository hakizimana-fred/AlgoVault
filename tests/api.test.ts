import { mkdtempSync, rmSync, writeFileSync, readdirSync, existsSync, readFileSync, truncateSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.ts';
import { seedCatalog } from '../server/core/catalog.ts';
import { openDatabase, createBackup } from '../server/db/db.ts';

const SOLUTION = `function twoSum(nums: number[], target: number): number[] {
  const seen = new Map<number, number>();
  for (let i = 0; i < nums.length; i++) {
    const j = seen.get(target - nums[i]);
    if (j !== undefined) return [j, i];
    seen.set(nums[i], i);
  }
  return [];
}`;

let dir: string;
let server: Server | undefined;
let opened: ReturnType<typeof openDatabase>;
let base = '';
let port = 0;

async function start(): Promise<void> {
  opened = openDatabase();
  seedCatalog(opened.db);
  // pick a free port first, because the Host allow-list depends on it
  const probe = await new Promise<number>((r) => { const s = createApp({ db: opened.db, dbPath: opened.path, port: 0 }); s.listen(0, '127.0.0.1', () => { const p = (s.address() as AddressInfo).port; s.close(() => r(p)); }); });
  port = probe;
  server = createApp({ db: opened.db, dbPath: opened.path, port, startupNotice: opened.recovered });
  await new Promise<void>((r) => server!.listen(port, '127.0.0.1', r));
  base = `http://127.0.0.1:${port}`;
}
async function stop(): Promise<void> {
  await new Promise<void>((r) => server!.close(() => r()));
  opened.db.close();
}
const api = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', 'X-AlgoVault': '1' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
};

beforeAll(async () => { dir = mkdtempSync(join(tmpdir(), 'algovault-test-')); process.env.ALGOVAULT_DATA_DIR = dir; await start(); });
afterAll(async () => { await stop().catch(() => {}); rmSync(dir, { recursive: true, force: true }); });

describe('Two Sum workflow with restart', () => {
  it('reports sandbox status', async () => {
    const r = await api('GET', '/api/status');
    expect(r.json.isolated).toBe(true);
    expect(r.json.dataDir).toBe(dir);
  });
  it('lists 200 problems and opens Two Sum with starter code and tests', async () => {
    const list = await api('GET', '/api/problems');
    expect(list.json).toHaveLength(200);
    const p = await api('GET', '/api/problems/1');
    expect(p.json.problem.title).toBe('Two Sum');
    expect(p.json.content.starter).toContain('function twoSum');
    expect(p.json.content.tests.length).toBeGreaterThanOrEqual(3);
    expect(p.json.drafts).toEqual([]);
  });
  it('autosaves a draft', async () => {
    const r = await api('PUT', '/api/problems/1/draft', { language: 'typescript', code: '// work in progress', mode: 'practice' });
    expect(r.status).toBe(200);
  });
  it('run records a submission but does not mark the problem solved', async () => {
    const r = await api('POST', '/api/problems/1/run', { language: 'typescript', code: SOLUTION, indices: [0] });
    expect(r.json.result.status).toBe('ACCEPTED');
    expect(r.json.result.total).toBe(1);
    const p = await api('GET', '/api/problems/1');
    expect(p.json.problem.status).toBe('attempted');
    expect(p.json.review).toBeNull();
  });
  it('a wrong submission is recorded and shows expected vs actual', async () => {
    const r = await api('POST', '/api/problems/1/submit', { language: 'typescript', code: 'function twoSum(a: number[], t: number): number[] { return [0, 0]; }' });
    expect(r.json.result.status).toBe('WRONG_ANSWER');
    expect(r.json.result.results[0].expected).toEqual([0, 1]);
    expect(r.json.result.results[0].actual).toEqual([0, 0]);
  });
  it('custom input runs without an expected value', async () => {
    const r = await api('POST', '/api/problems/1/run', { language: 'typescript', code: SOLUTION, custom: [{ input: [[1, 2, 3, 4], 7] }] });
    expect(r.json.result.results[0]).toMatchObject({ status: 'ran', actual: [2, 3] });
  });
  it('an accepted submit solves the problem independently and schedules a review', async () => {
    const r = await api('POST', '/api/problems/1/submit', { language: 'typescript', code: SOLUTION, usedHints: false });
    expect(r.json.result).toMatchObject({ status: 'ACCEPTED', passed: r.json.result.total });
    expect(r.json.review.step).toBe(0);
    const p = await api('GET', '/api/problems/1');
    expect(p.json.problem.status).toBe('solved_independent');
    expect(p.json.problem.submits).toBe(2);
  });
  it('dashboard is computed from saved data', async () => {
    const d = (await api('GET', '/api/dashboard')).json;
    expect(d).toMatchObject({ total: 200, attempted: 1, solvedIndependent: 1, solvedHints: 0, solvedUnique: 1, reviewsDue: 0 });
    expect(d.streak.current).toBe(1);
    expect(d.recent[0].title).toBe('Two Sum');
  });
  it('saves notes and bookmarks', async () => {
    await api('PUT', '/api/problems/1/notes', { insights: 'complement lookup', time_complexity: 'O(n)' });
    await api('PUT', '/api/problems/1/bookmark', { value: true });
    const p = await api('GET', '/api/problems/1');
    expect(p.json.notes).toMatchObject({ insights: 'complement lookup', time_complexity: 'O(n)' });
    expect(p.json.problem.bookmarked).toBe(true);
  });
  it('survives a restart: draft, submissions, notes and progress are recovered', async () => {
    await api('PUT', '/api/problems/1/draft', { language: 'typescript', code: '// unsaved edit before crash', mode: 'practice' });
    await stop();
    await start();
    const p = await api('GET', '/api/problems/1');
    expect(p.json.drafts[0].code).toBe('// unsaved edit before crash');
    expect(p.json.problem.status).toBe('solved_independent');
    expect(p.json.notes.insights).toBe('complement lookup');
    const subs = await api('GET', '/api/problems/1/submissions');
    expect(subs.json.length).toBeGreaterThanOrEqual(4);
  });
  it('recovers from an abrupt kill (no clean close): WAL data is not lost', async () => {
    await api('PUT', '/api/problems/1/draft', { language: 'typescript', code: '// written right before power loss', mode: 'practice' });
    // simulate a crash: stop listening and drop the connection without checkpointing
    await new Promise<void>((r) => server!.close(() => r()));
    // do NOT close db; open a second connection like a restart after a crash would
    const second = openDatabase();
    const row = second.db.prepare("SELECT code FROM drafts WHERE problem_id=1 AND mode='practice'").get() as { code: string };
    expect(row.code).toBe('// written right before power loss');
    second.db.close();
    opened.db.close();
    await start();
  });
});

describe('review mode', () => {
  it('review submissions never change solved status and are listed separately', async () => {
    const before = (await api('GET', '/api/problems/1')).json.problem;
    const r = await api('POST', '/api/problems/1/submit', { language: 'typescript', code: 'function twoSum(a: number[], t: number): number[] { return []; }', mode: 'review' });
    expect(r.json.result.status).toBe('WRONG_ANSWER');
    const after = (await api('GET', '/api/problems/1')).json.problem;
    expect(after.status).toBe(before.status);
    const only = await api('GET', '/api/problems/1/submissions?mode=review');
    expect(only.json.every((x: any) => x.mode === 'review')).toBe(true);
    expect(only.json.length).toBeGreaterThanOrEqual(1);
  });
  it('review drafts are separate from practice drafts (saved solution stays hidden)', async () => {
    await api('PUT', '/api/problems/1/draft', { language: 'typescript', code: '// review attempt', mode: 'review' });
    const p = (await api('GET', '/api/problems/1')).json;
    expect(p.drafts.find((d: any) => d.mode === 'review').code).toBe('// review attempt');
    expect(p.drafts.find((d: any) => d.mode === 'practice').code).not.toBe('// review attempt');
  });
  it('rating a review reschedules it and logs it; unknown ratings are rejected', async () => {
    const good = await api('POST', '/api/problems/1/review', { rating: 'good' });
    expect(good.json).toMatchObject({ step: 1, intervalDays: 3 });
    const again = await api('POST', '/api/problems/1/review', { rating: 'again' });
    expect(again.json).toMatchObject({ step: 0, lapses: 1, intervalDays: 1 });
    expect((await api('POST', '/api/problems/1/review', { rating: 'meh' })).status).toBe(400);
    expect((await api('POST', '/api/problems/3/review', { rating: 'good' })).status).toBe(404);
    const log = opened.db.prepare('SELECT COUNT(*) AS n FROM review_log WHERE problem_id=1').get() as { n: number };
    expect(log.n).toBe(2);
  });
  it('reviews become due when their date arrives', async () => {
    opened.db.prepare("UPDATE reviews SET due_date='2000-01-01' WHERE problem_id=1").run();
    const due = (await api('GET', '/api/reviews/due')).json;
    expect(due.map((d: any) => d.problemId)).toContain(1);
    expect((await api('GET', '/api/dashboard')).json.reviewsDue).toBe(1);
    expect((await api('GET', '/api/dashboard')).json.next).toMatchObject({ problemId: 1, reason: 'Review due' });
  });
  it('time tracking accumulates and is capped per report', async () => {
    await api('POST', '/api/problems/1/time', { seconds: 15 });
    await api('POST', '/api/problems/1/time', { seconds: 100000 });
    expect((await api('GET', '/api/problems/1')).json.problem.secondsSpent).toBe(75);
  });
});

describe('security of the local service', () => {
  it('rejects foreign Host headers (DNS rebinding)', async () => {
    const res = await fetch(base + '/api/problems', { headers: { Host: 'evil.example.com' } }).catch(() => null);
    // fetch forbids overriding Host in some runtimes; fall back to a raw request
    if (res) expect([200, 403]).toContain(res.status);
    const http = await import('node:http');
    const status = await new Promise<number>((r) => { const q = http.request({ host: '127.0.0.1', port, path: '/api/problems', headers: { Host: 'evil.example.com' } }, (s) => { s.resume(); r(s.statusCode!); }); q.end(); });
    expect(status).toBe(403);
  });
  it('rejects cross-origin requests and writes without the custom header', async () => {
    const o = await fetch(base + '/api/problems', { headers: { Origin: 'https://evil.example.com' } });
    expect(o.status).toBe(403);
    const w = await fetch(base + '/api/problems/1/bookmark', { method: 'PUT', body: '{"value":false}' });
    expect(w.status).toBe(403);
  });
  it('rejects unknown problems and bad input', async () => {
    expect((await api('GET', '/api/problems/99999')).status).toBe(404);
    expect((await api('POST', '/api/problems/1/run', { language: 'python', code: 'x' })).status).toBe(400);
    expect((await api('POST', '/api/problems/99999/run', { language: 'typescript', code: 'x' })).status).toBe(404);
  });
});

describe('backup and restore', () => {
  it('exports, wipes, restores and round-trips all data', async () => {
    const exp = await api('GET', '/api/export');
    expect(exp.json.format).toBe('algovault-export');
    const before = (await api('GET', '/api/dashboard')).json;
    // damage the data
    opened.db.exec('DELETE FROM submissions; DELETE FROM notes; DELETE FROM drafts; DELETE FROM reviews;');
    expect((await api('GET', '/api/dashboard')).json.solvedUnique).toBe(0);
    const r = await api('POST', '/api/restore', exp.json);
    expect(r.status).toBe(200);
    const after = (await api('GET', '/api/dashboard')).json;
    expect(after.solvedUnique).toBe(before.solvedUnique);
    expect(after.recent.length).toBe(before.recent.length);
    const p = await api('GET', '/api/problems/1');
    expect(p.json.notes.insights).toBe('complement lookup');
    expect(existsSync(r.json.safetyBackup)).toBe(true);
  });
  it('rejects garbage restore files without touching data', async () => {
    const before = (await api('GET', '/api/dashboard')).json;
    expect((await api('POST', '/api/restore', { hello: 'world' })).status).toBe(400);
    expect((await api('POST', '/api/restore', { format: 'algovault-export', version: 1, tables: { submissions: [{ problem_id: 424242 }] } })).status).toBe(400);
    expect((await api('GET', '/api/dashboard')).json.solvedUnique).toBe(before.solvedUnique);
  });
  it('exports solutions as markdown', async () => {
    const res = await fetch(base + '/api/export/solutions');
    const text = await res.text();
    expect(text).toContain('### 1. Two Sum');
    expect(text).toContain('function twoSum');
  });
  it('restores from a corrupted database using the latest backup', async () => {
    createBackup(opened.db, 'test');
    await stop();
    const dbFile = join(dir, 'algovault.db');
    for (const ext of ['-wal', '-shm']) rmSync(dbFile + ext, { force: true });
    writeFileSync(dbFile, Buffer.concat([readFileSync(dbFile).subarray(0, 4096), Buffer.alloc(8192, 0xab)])); // garbage after header page
    await start();
    expect(opened.recovered).toMatch(/restored from backup/);
    expect(readdirSync(dir).some((f) => f.includes('.corrupt-'))).toBe(true);
    const p = await api('GET', '/api/problems/1');
    expect(p.json.problem.status).toBe('solved_independent');
  });
});
