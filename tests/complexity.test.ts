import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.ts';
import { seedCatalog } from '../server/core/catalog.ts';
import { openDatabase } from '../server/db/db.ts';
import { runBenchmark, EXPERIMENTS } from '../server/learn/bench.ts';
import { EXERCISES } from '../server/learn/complexity-exercises.ts';
import { growthOf, predictionFor, CHOICES } from '../shared/complexity.ts';

const pts = (f: (n: number) => number, ns = [100, 200, 400, 800, 1600]) => ns.map((n) => ({ n, ms: f(n), medianMs: f(n), status: 'ok' as const }));

describe('growth estimation', () => {
  it('recovers exponents of synthetic data', () => {
    expect(growthOf(pts((n) => n * 0.01))!.exponent).toBeCloseTo(1, 2);
    expect(growthOf(pts((n) => n * n * 1e-5))!.exponent).toBeCloseTo(2, 2);
    expect(growthOf(pts((n) => n * n * 1e-5))!.doublingRatio).toBeCloseTo(4, 1);
  });
  it('refuses to fit data that is below clock noise or too short', () => {
    expect(growthOf(pts(() => 0.001))).toBeNull();
    expect(growthOf(pts((n) => n, [10, 20]))).toBeNull();
  });
  it('buckets doubling ratios into predictions', () => {
    expect(predictionFor(1.0)).toBe('flat'); expect(predictionFor(2.1)).toBe('double'); expect(predictionFor(4)).toBe('quad'); expect(predictionFor(9)).toBe('steep');
  });
});

describe('content integrity', () => {
  it('every exercise answer is one of the offered classes, with an explanation', () => {
    for (const e of EXERCISES) { expect(CHOICES).toContain(e.answer); expect(e.explanation.length).toBeGreaterThan(20); }
    expect(new Set(EXERCISES.map((e) => e.id)).size).toBe(EXERCISES.length);
  });
  it('every implementation is valid and agrees across implementations on a small input', async () => {
    for (const exp of EXPERIMENTS) {
      const outs = exp.impls.map((i) => { const f = new Function(`${i.code}; return solve;`)() as (...a: unknown[]) => unknown; return JSON.stringify(f(...(exp.id === 'enumeration' ? [3] : exp.gen(exp.sizes[0]!)))); });
      if (['two-sum', 'sorting', 'duplicates', 'fibonacci', 'search'].includes(exp.id)) expect(new Set(outs).size).toBe(1);
    }
  });
});

describe('real measurements in the sandbox', () => {
  it('Two Sum: brute force grows clearly faster than the hash map', async () => {
    const r = await runBenchmark({ experiment: 'two-sum' });
    const brute = r.series.find((s) => s.id === 'brute')!, hash = r.series.find((s) => s.id === 'hash')!;
    expect(brute.points.every((p) => p.status === 'ok')).toBe(true);
    const gb = growthOf(brute.points)!;
    expect(gb.exponent).toBeGreaterThan(1.5);
    const last = (s: typeof brute) => s.points[s.points.length - 1]!.ms!;
    expect(last(brute)).toBeGreaterThan(last(hash) * 5);
    expect(r.notes.join(' ')).toContain('cannot prove');
  }, 60_000);
  it('runs a learner-supplied implementation, and reports syntax errors', async () => {
    const r = await runBenchmark({ experiment: 'amortized', impls: ['push'], custom: { name: 'mine', code: 'function solve(n) { let c = 0; for (let i = 0; i < n; i++) c++; return c; }' } });
    expect(r.series.map((s) => s.id)).toEqual(['push', 'custom']);
    await expect(runBenchmark({ experiment: 'amortized', impls: [], custom: { name: 'x', code: 'function solve( {' } })).rejects.toThrow(/syntax/);
  }, 60_000);
  it('a custom implementation that never finishes is reported as timeout, not as a result', async () => {
    const r = await runBenchmark({ experiment: 'fibonacci', impls: [], custom: { name: 'slow', code: 'function solve(n) { while (true) {} }' } });
    expect(r.series[0]!.points.every((p) => p.status === 'timeout' && p.ms === null)).toBe(true);
  }, 90_000);
});

describe('API', () => {
  let dir: string; let server: Server; let opened: ReturnType<typeof openDatabase>; let base = '';
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'algovault-cx-')); process.env.ALGOVAULT_DATA_DIR = dir; opened = openDatabase(); seedCatalog(opened.db);
    const port = await new Promise<number>((r) => { const s = createApp({ db: opened.db, dbPath: opened.path, port: 0 }); s.listen(0, '127.0.0.1', () => { const p = (s.address() as AddressInfo).port; s.close(() => r(p)); }); });
    server = createApp({ db: opened.db, dbPath: opened.path, port }); await new Promise<void>((r) => server.listen(port, '127.0.0.1', r)); base = `http://127.0.0.1:${port}`;
  });
  afterAll(async () => { await new Promise<void>((r) => server.close(() => r())); opened.db.close(); rmSync(dir, { recursive: true, force: true }); });
  const api = async (m: string, p: string, b?: unknown) => { const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', 'X-AlgoVault': '1' }, body: b === undefined ? undefined : JSON.stringify(b) }); const t = await r.text(); let j: any; try { j = JSON.parse(t); } catch { j = t; } return { status: r.status, json: j }; };

  it('requires a prediction before running, then stores prediction and result', async () => {
    expect((await api('POST', '/api/complexity/run', { experiment: 'amortized', predictions: {} })).status).toBe(409);
    const r = await api('POST', '/api/complexity/run', { experiment: 'amortized', impls: ['push'], predictions: { push: 'double' } });
    expect(r.status).toBe(200);
    const row = opened.db.prepare('SELECT predictions_json FROM complexity_runs').get() as { predictions_json: string };
    expect(JSON.parse(row.predictions_json)).toEqual({ push: 'double' });
  }, 60_000);
  it('exercises hide answers, demand reasoning, and grade after answering', async () => {
    const list = await api('GET', '/api/complexity/exercises');
    expect(JSON.stringify(list.json)).not.toContain('explanation');
    expect((await api('POST', '/api/complexity/exercises/single-loop/answer', { choice: 'O(n)', reasoning: '' })).status).toBe(400);
    const bad = await api('POST', '/api/complexity/exercises/single-loop/answer', { choice: 'O(n²)', reasoning: 'two loops I think' });
    expect(bad.json.correct).toBe(false); expect(bad.json.answer).toBe('O(n)');
    const ok = await api('POST', '/api/complexity/exercises/single-loop/answer', { choice: 'O(n)', reasoning: 'one pass over the array' });
    expect(ok.json.correct).toBe(true);
    const after = await api('GET', '/api/complexity/exercises');
    expect(after.json.progress['single-loop']).toEqual({ solved: true, attempts: 2 });
  });
});
