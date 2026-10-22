import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { QUESTIONS } from '../server/learn/diagnostic.ts';
import { exportAll } from '../server/core/backup.ts';
import { startTestServer } from './helpers.ts';

let t: Awaited<ReturnType<typeof startTestServer>>;
beforeAll(async () => { t = await startTestServer(); });
afterAll(async () => { await t.stop(); });

const GOOD = `function twoSum(nums: number[], target: number): number[] { const m = new Map<number, number>(); for (let i = 0; i < nums.length; i++) { const j = m.get(target - nums[i]); if (j !== undefined) return [j, i]; m.set(nums[i], i); } return []; }`;
const BAD = `function twoSum(nums: number[], target: number): number[] { return [0, 0]; }`;

describe('learning summary through the real API', () => {
  it('a new learner gets the diagnostic first, all skills Unknown, no weaknesses invented', async () => {
    const s = (await t.api('GET', '/api/learning')).json;
    expect(s.skills).toHaveLength(11); expect(s.skills.every((k: any) => k.state === 'Unknown')).toBe(true);
    expect(s.weaknesses).toEqual([]); expect(s.recommendations[0].kind).toBe('diagnostic');
  });
  it('rejects incomplete diagnostics, then grades and stores a complete one', async () => {
    expect((await t.api('POST', '/api/diagnostic', { answers: { 'trace-vars': 2 } })).status).toBe(400);
    const answers = Object.fromEntries(QUESTIONS.map((q) => [q.id, q.stage <= 2 ? q.answer : -1]));
    const r = await t.api('POST', '/api/diagnostic', { answers });
    expect(r.status).toBe(200); expect(r.json.startStage).toBe(3);
    const s = (await t.api('GET', '/api/learning')).json;
    expect(s.diagnosticTaken).toBe(true);
    expect(s.recommendations[0].kind).not.toBe('diagnostic');
    expect(s.skills.find((k: any) => k.skill === 'hash-map operations').state).toBe('Learning'); // diagnostic evidence exists but is light
    expect((await t.api('GET', '/api/diagnostic')).json.last.correct).toBeGreaterThan(5);
  });
  it('real attempts change the model: failures are not weaknesses yet, a solve adds evidence', async () => {
    await t.api('POST', '/api/problems/1/submit', { language: 'typescript', code: BAD });
    let s = (await t.api('GET', '/api/learning')).json;
    expect(s.weaknesses.every((w: any) => w.kind !== 'demonstrated')).toBe(true); // one failed submit is insufficient evidence
    await t.api('POST', '/api/problems/1/submit', { language: 'typescript', code: GOOD });
    s = (await t.api('GET', '/api/learning')).json;
    const hm = s.skills.find((k: any) => k.skill === 'hash-map operations');
    expect(hm.evidenceCount).toBeGreaterThan(0); expect(hm.because.join(' ')).toContain('Two Sum');
    expect(s.recommendations.length).toBeGreaterThan(0); expect(s.recommendations.every((r: any) => r.reason.length > 10)).toBe(true);
    expect(s.recommendations.some((r: any) => r.kind === 'review' || r.kind === 'progress')).toBe(true);
  });
  it('diagnostic attempts are included in export', () => { expect(exportAll(t.db).tables.diagnostic_attempts!.length).toBe(1); });
});
