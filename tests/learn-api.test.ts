import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.ts';
import { seedCatalog } from '../server/core/catalog.ts';
import { openDatabase } from '../server/db/db.ts';
import { exportAll } from '../server/core/backup.ts';

const BUGGY = `function twoSum(nums: number[], target: number): number[] {
  const seen = new Map<number, number>();
  for (let i = 0; i < nums.length; i++) {
    seen.set(nums[i], i);
    const j = seen.get(target - nums[i]);
    if (j !== undefined) return [j, i];
  }
  return [];
}`;

let dir: string; let server: Server; let opened: ReturnType<typeof openDatabase>; let base = '';
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'algovault-learn-')); process.env.ALGOVAULT_DATA_DIR = dir;
  opened = openDatabase(); seedCatalog(opened.db);
  const port = await new Promise<number>((r) => { const s = createApp({ db: opened.db, dbPath: opened.path, port: 0 }); s.listen(0, '127.0.0.1', () => { const p = (s.address() as AddressInfo).port; s.close(() => r(p)); }); });
  server = createApp({ db: opened.db, dbPath: opened.path, port });
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
  base = `http://127.0.0.1:${port}`;
});
afterAll(async () => { await new Promise<void>((r) => server.close(() => r())); opened.db.close(); rmSync(dir, { recursive: true, force: true }); });
const api = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', 'X-AlgoVault': '1' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let json: any; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
};

describe('Detective through the API', () => {
  it('returns findings with a failed run and stores them', async () => {
    const r = await api('POST', '/api/problems/1/run', { language: 'typescript', code: BUGGY });
    expect(r.json.result.status).toBe('WRONG_ANSWER');
    expect(r.json.findings.map((f: any) => f.rule)).toContain('same-element-twice');
    const row = opened.db.prepare('SELECT COUNT(*) AS n FROM submission_findings WHERE submission_id = ?').get(r.json.submissionId) as { n: number };
    expect(row.n).toBeGreaterThan(0);
  });
});

describe('Tracer through the API', () => {
  it('traces a stored test case and a custom input', async () => {
    const t = await api('POST', '/api/problems/1/trace', { code: BUGGY, index: 0 });
    expect(t.status).toBe(200);
    expect(t.json.ok).toBe(true);
    expect(t.json.events.length).toBeGreaterThan(3);
    const c = await api('POST', '/api/problems/1/trace', { code: BUGGY, custom: [[2, 7], 9] });
    expect(c.json.status).toBe('ran');
    const bad = await api('POST', '/api/problems/1/trace', { code: 'function (', index: 0 });
    expect(bad.json.status).toBe('COMPILE_ERROR');
  });
});

describe('Coach', () => {
  it('level 0 reveals no help; escalation is one level at a time and is recorded', async () => {
    let c = await api('GET', '/api/problems/1/coach');
    expect(c.json.maxLevel).toBe(0);
    expect(c.json.steps).toHaveLength(10);
    expect(c.json.steps.every((s: any) => s.help.length === 0)).toBe(true);
    expect(c.json.hasAuthoredGuide).toBe(true);
    expect((await api('POST', '/api/problems/1/coach/level', { level: 3 })).status).toBe(409);
    expect((await api('POST', '/api/problems/1/coach/level', { level: 1 })).status).toBe(200);
    c = await api('GET', '/api/problems/1/coach');
    expect(c.json.maxLevel).toBe(1);
    expect(c.json.steps.flatMap((s: any) => s.help).every((h: any) => h.level === 1)).toBe(true);
    // asking for a level above what was unlocked is clamped
    c = await api('GET', '/api/problems/1/coach?level=3');
    expect(c.json.level).toBe(1);
  });
  it('withholds the reference answer until the learner wrote their own', async () => {
    expect((await api('POST', '/api/problems/1/coach/reveal', { step: 'brute' })).status).toBe(409);
    await api('PUT', '/api/problems/1/coach/answer', { step: 'brute', answer: 'Check every pair of numbers.' });
    const r = await api('POST', '/api/problems/1/coach/reveal', { step: 'brute' });
    expect(r.status).toBe(200);
    expect(r.json.reference).toContain('nums[i] + nums[j]');
    const c = await api('GET', '/api/problems/1/coach');
    expect(c.json.references.brute).toContain('nums[i]');
  });
  it('says so when no authored reference exists instead of inventing one', async () => {
    await api('PUT', '/api/problems/217/coach/answer', { step: 'brute', answer: 'Compare every pair of elements.' });
    expect((await api('POST', '/api/problems/217/coach/reveal', { step: 'brute' })).status).toBe(404);
    const c = await api('GET', '/api/problems/217/coach');
    expect(c.json.hasAuthoredGuide).toBe(false);
  });
  it('coach usage marks later submissions as hint-assisted', async () => {
    const r = await api('POST', '/api/problems/1/submit', { language: 'typescript', code: BUGGY.replace('seen.set(nums[i], i);\n    ', '').replace('return [j, i];', 'return [j, i];\n    seen.set(nums[i], i);') });
    const s = await api('GET', `/api/submissions/${r.json.submissionId}`);
    expect(s.json.usedHints).toBe(true);
  });
  it('coach and findings data are part of the export', () => {
    const e = exportAll(opened.db);
    expect(e.tables.coach_progress!.length).toBeGreaterThan(0);
    expect(e.tables.submission_findings!.length).toBeGreaterThan(0);
    expect(e.tables.learn_events!.some((x) => x.kind === 'coach_level')).toBe(true);
  });
});
