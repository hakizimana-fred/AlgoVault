import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exportAll } from '../server/core/backup.ts';
import { startTestServer } from './helpers.ts';

let t: Awaited<ReturnType<typeof startTestServer>>;
beforeAll(async () => { t = await startTestServer(); }); afterAll(async () => { await t.stop(); });

const BAD = `function twoSum(nums: number[], target: number): number[] {\n  const seen = new Map<number, number>();\n  for (let i = 0; i < nums.length; i++) {\n    seen.set(nums[i], i);\n    const j = seen.get(target - nums[i]);\n    if (j !== undefined) return [j, i];\n  }\n  return [];\n}`;
const GOOD = `function twoSum(nums: number[], target: number): number[] {\n  const seen = new Map<number, number>();\n  for (let i = 0; i < nums.length; i++) {\n    const j = seen.get(target - nums[i]);\n    if (j !== undefined) return [j, i];\n    seen.set(nums[i], i);\n  }\n  return [];\n}`;
const EXPLAIN = 'I keep a hash map of values seen so far. The partner of each number is target minus the number, so I look it up; because every pair is found when its second element is processed, one pass suffices. O(n) time and space; a single element has no pair.';

describe('journal, comparison, explanation and knowledge base', () => {
  let badId = 0, goodId = 0;
  it('records the story of a problem: failed attempt with its symptom, hints used, accepted solution', async () => {
    const a = await t.api('POST', '/api/problems/1/submit', { language: 'typescript', code: BAD }); badId = a.json.submissionId;
    await t.api('POST', '/api/problems/1/coach/level', { level: 1 });
    await t.api('PUT', '/api/problems/1/coach/answer', { step: 'brute', answer: 'Try every pair of numbers.' });
    await t.api('POST', '/api/learn-events', { kind: 'finding_hint', problemId: 1, detail: {} });
    await t.api('PUT', '/api/problems/1/notes', { insights: 'Check the complement before storing the current number', time_complexity: 'O(n)' });
    const g = await t.api('POST', '/api/problems/1/submit', { language: 'typescript', code: GOOD }); goodId = g.json.submissionId;
    const j = (await t.api('GET', '/api/problems/1/journal')).json;
    expect(j.attempts.map((x: any) => x.status)).toEqual(['WRONG_ANSWER', 'ACCEPTED']);
    expect(j.attempts[0].symptom).toContain('same index twice');
    expect(j.hints).toMatchObject({ coachLevel: 1, findingHints: 1 });
    expect(j.solution.code).toBe(GOOD); expect(j.solution.usedHints).toBe(true);
    expect(j.coach.answers.brute).toContain('every pair'); expect(j.notes.insights).toContain('complement');
  });
  it('compares two attempts with a line diff, and refuses submissions of another problem', async () => {
    const c = (await t.api('GET', `/api/problems/1/compare?a=${badId}&b=${goodId}`)).json;
    expect(c.a.status).toBe('WRONG_ANSWER'); expect(c.b.status).toBe('ACCEPTED');
    expect(c.stats.added).toBe(1); expect(c.stats.removed).toBe(1);
    expect(c.diff.filter((d: any) => d.type === 'add')[0].text).toContain('seen.set');
    expect((await t.api('GET', `/api/problems/217/compare?a=${badId}&b=${goodId}`)).status).toBe(404);
  });
  it('assesses an explanation, keeps incomplete ones, and recommends a review for what is missing', async () => {
    expect((await t.api('POST', '/api/problems/1/explanation', { text: 'short' })).status).toBe(400);
    const weak = await t.api('POST', '/api/problems/1/explanation', { text: 'I just try all the pairs of numbers until one of them adds up to the target value, and that is it.' });
    expect(weak.json.assessment.complete).toBe(false); expect(weak.json.assessment.review.length).toBeGreaterThan(0);
    const strong = await t.api('POST', '/api/problems/1/explanation', { text: EXPLAIN }); expect(strong.json.assessment.complete).toBe(true);
    const j = (await t.api('GET', '/api/problems/1/journal')).json;
    expect(j.explanations.map((e: any) => e.complete)).toEqual([true, false]); // newest first, both kept
  });
  it('searches everything the learner wrote, locally, and ranks relevant hits first', async () => {
    const r = (await t.api('GET', '/api/kb/search?q=number')).json;
    expect(r.length).toBeGreaterThanOrEqual(2); expect(r.every((h: any) => h.problemId === 1)).toBe(true);
    expect(r.map((h: any) => h.kind)).toEqual(expect.arrayContaining(['note', 'explanation', 'coach']));
    expect(r[0].snippet.toLowerCase()).toContain('number');
    expect((await t.api('GET', '/api/kb/search?q=zzzznothing')).json).toEqual([]);
    expect((await t.api('GET', '/api/kb/search?q=')).json).toEqual([]);
    const list = (await t.api('GET', '/api/kb')).json; expect(list[0]).toMatchObject({ problemId: 1, solved: true, explanations: 2 });
  });
  it('explanations count as evidence for the skill, and are exported', async () => {
    const s = (await t.api('GET', '/api/learning')).json; const hm = s.skills.find((k: any) => k.skill === 'array traversal');
    expect(hm.evidenceCount).toBe(3); /* solved + two explanations */ expect(hm.because.join(' ')).toContain('lab exercises');
    expect(exportAll(t.db).tables.explanations).toHaveLength(2);
  });
});
