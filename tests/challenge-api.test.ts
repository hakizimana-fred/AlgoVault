import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exportAll } from '../server/core/backup.ts';
import { templateById } from '../server/learn/challenges.ts';
import { startTestServer } from './helpers.ts';

let t: Awaited<ReturnType<typeof startTestServer>>;
beforeAll(async () => { t = await startTestServer(); }); afterAll(async () => { await t.stop(); });
const body = (over: Record<string, unknown> = {}) => ({ template: 'lower-bound', seed: 11, mode: 'solve', params: { size: 10, distribution: 'duplicates' }, ...over });

describe('challenge API', () => {
  it('lists templates and generates a labelled challenge without leaking the reference solution', async () => {
    const list = (await t.api('GET', '/api/challenges/templates')).json; expect(list.length).toBe(16); expect(list[0].properties.length).toBeGreaterThan(0);
    const g = (await t.api('POST', '/api/challenges/generate', body())).json;
    expect(g.label).toContain('not a LeetCode problem'); expect(g.code).toContain('lowerBound'); expect(g.examples).toHaveLength(3); expect(g.totalTests).toBeGreaterThan(8);
    expect(JSON.stringify(g)).not.toContain('Math.floor((hi - lo) / 2)'); // the reference implementation is never sent
    expect((await t.api('POST', '/api/challenges/generate', body())).json.examples).toEqual(g.examples); // deterministic
  });
  it('validates requests', async () => {
    expect((await t.api('POST', '/api/challenges/generate', body({ template: 'nope' }))).status).toBe(400);
    expect((await t.api('POST', '/api/challenges/generate', body({ seed: 0 }))).status).toBe(400);
    expect((await t.api('POST', '/api/challenges/generate', body({ params: { size: 1e12 } }))).json.params.size).toBe(500); // clamped, not trusted
    expect((await t.api('POST', '/api/challenges/run', { ...body(), code: 'x', language: 'cobol' })).status).toBe(400);
  });
  it('solve mode: a wrong attempt is diagnosed, the draft survives, the correct solution is accepted and recorded once as solved', async () => {
    const r = body();
    const bad = (await t.api('POST', '/api/challenges/run', { ...r, language: 'typescript', code: 'function lowerBound(nums: number[], target: number): number { return nums.indexOf(target); }' })).json;
    expect(bad.fixed).toBe(false); expect(bad.result.status).toBe('WRONG_ANSWER'); expect(Array.isArray(bad.findings)).toBe(true); // an unexplained numeric mismatch legitimately yields no confident finding
    const key = (await t.api('POST', '/api/challenges/generate', r)).json.key;
    expect((await t.api('GET', `/api/challenges/draft?key=${encodeURIComponent(key)}`)).json.code).toContain('indexOf'); // saved before running
    const ok = (await t.api('POST', '/api/challenges/run', { ...r, language: 'typescript', code: templateById('lower-bound').ref })).json; expect(ok.fixed).toBe(true);
    await t.api('POST', '/api/challenges/run', { ...r, language: 'typescript', code: templateById('lower-bound').ref });
    expect((await t.api('GET', '/api/challenges/progress')).json).toEqual([{ template: 'lower-bound', mode: 'solve', solved: 1 }]);
  }, 60_000);
  it('mutation mode: a buggy program that fails tests; hints are sequential and need an attempt; fixing it reveals the bug', async () => {
    const r = body({ template: 'longest-run', mode: 'mutation', seed: 4 });
    const g = (await t.api('POST', '/api/challenges/generate', r)).json; expect(g.failing).toBeGreaterThan(0); expect(g.statement).toContain('exactly one injected defect'); expect(g.code).not.toBe(templateById('longest-run').ref);
    expect((await t.api('POST', '/api/challenges/reveal', { ...r, level: 1 })).status).toBe(409); // must try first
    const first = (await t.api('POST', '/api/challenges/run', { ...r, language: 'typescript', code: g.code })).json; expect(first.fixed).toBe(false); expect(first.revealed).toBeUndefined();
    expect((await t.api('POST', '/api/challenges/reveal', { ...r, level: 2 })).status).toBe(409); // one level at a time
    const l1 = (await t.api('POST', '/api/challenges/reveal', { ...r, level: 1 })).json; expect(l1.text).toContain('bug');
    expect((await t.api('POST', '/api/challenges/reveal', { ...r, level: 2 })).json.text).toMatch(/line \d+/);
    expect((await t.api('POST', '/api/challenges/reveal', { ...r, level: 3 })).json.text).toContain('original correct code');
    const fixed = (await t.api('POST', '/api/challenges/run', { ...r, language: 'typescript', code: templateById('longest-run').ref })).json;
    expect(fixed.fixed).toBe(true); expect(fixed.revealed.description.length).toBeGreaterThan(5);
    expect((await t.api('POST', '/api/challenges/reveal', { template: 'longest-run', seed: 4, mode: 'solve', level: 1 })).status).toBe(400); // no hints in solve mode
  }, 90_000);
  it('infrastructure problems are not recorded as attempts; solved challenges feed the learner model and the export', async () => {
    const ex = exportAll(t.db).tables; expect(ex.challenge_attempts!.every((a) => a.status !== 'INTERNAL_ERROR')).toBe(true);
    expect(ex.challenge_state!.filter((s) => s.solved_at).length).toBe(2); expect(ex.challenge_drafts!.length).toBeGreaterThanOrEqual(2);
    const s = (await t.api('GET', '/api/learning')).json;
    const dbg = s.skills.find((k: any) => k.skill === 'debugging'); expect(dbg.evidenceCount).toBeGreaterThan(0);
    const bs = s.skills.find((k: any) => k.skill === 'binary search boundaries'); expect(bs.evidenceCount).toBeGreaterThan(0);
  });
});
