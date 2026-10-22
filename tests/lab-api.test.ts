import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exportAll } from '../server/core/backup.ts';
import { startTestServer } from './helpers.ts';

let t: Awaited<ReturnType<typeof startTestServer>>;
beforeAll(async () => { t = await startTestServer(); }); afterAll(async () => { await t.stop(); });

describe('free-form trace endpoint', () => {
  it('traces a recursive function on given arguments', async () => {
    const r = await t.api('POST', '/api/trace-free', { code: 'function solve(n) { return n <= 1 ? 1 : n * solve(n - 1); }', fn: 'solve', args: [4] });
    expect(r.json.ok).toBe(true); expect(r.json.status).toBe('ran'); expect(r.json.actual).toBe(24);
    expect(r.json.events.filter((e: any) => e.k === 'call')).toHaveLength(4);
  });
  it('validates input and reports user errors as results, not crashes', async () => {
    expect((await t.api('POST', '/api/trace-free', { code: 'x', fn: 'a b', args: [] })).status).toBe(400);
    expect((await t.api('POST', '/api/trace-free', { code: 'x', fn: 'solve', args: 'nope' })).status).toBe(400);
    expect((await t.api('POST', '/api/trace-free', { code: 'x'.repeat(30000), fn: 'solve', args: [] })).status).toBe(413);
    const syntax = await t.api('POST', '/api/trace-free', { code: 'function solve( {', fn: 'solve', args: [1] }); expect(syntax.json.status).toBe('COMPILE_ERROR');
    const missing = await t.api('POST', '/api/trace-free', { code: 'function other() {}', fn: 'solve', args: [1] }); expect(missing.json.ok).toBe(false); expect(missing.json.message).toContain('solve');
    const boom = await t.api('POST', '/api/trace-free', { code: 'function solve(n) { return solve(n + 1); }', fn: 'solve', args: [1] }); expect(boom.json.status).toBe('error'); expect(boom.json.error).toContain('call stack');
  });
});

describe('DP attempts feed the learner model', () => {
  it('records attempts, validates them, exports them, and counts them as (light) evidence for dynamic programming', async () => {
    expect((await t.api('POST', '/api/dp/attempt', { problem: 'nope', mode: 'blank' })).status).toBe(400);
    await t.api('POST', '/api/dp/attempt', { problem: 'coins', mode: 'blank', checks: 2, reveals: 0 });
    await t.api('POST', '/api/dp/attempt', { problem: 'lcs', mode: 'guided', checks: 1, reveals: 3 });
    expect(exportAll(t.db).tables.dp_attempts).toHaveLength(2);
    const s = (await t.api('GET', '/api/learning')).json;
    const dp = s.skills.find((k: any) => k.skill === 'dynamic programming');
    expect(dp.evidenceCount).toBe(2); expect(dp.state).toBe('Learning'); // little evidence, never more than a light claim
    expect(dp.because.join(' ')).toContain('lab exercises');
  });
});
