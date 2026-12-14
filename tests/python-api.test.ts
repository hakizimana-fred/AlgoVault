import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PY_SOLUTIONS } from './python-solutions.ts';
import { startTestServer } from './helpers.ts';

let t: Awaited<ReturnType<typeof startTestServer>>;
beforeAll(async () => { t = await startTestServer(); });
afterAll(async () => { await t.stop(); });

const TS_SOLUTION = `function twoSum(nums: number[], target: number): number[] {
  const seen = new Map<number, number>();
  for (let i = 0; i < nums.length; i++) { const j = seen.get(target - nums[i]); if (j !== undefined) return [j, i]; seen.set(nums[i], i); }
  return [];
}`;

describe('Python through the API', () => {
  it('serves a Python starter next to the TypeScript and JavaScript ones', async () => {
    const r = (await t.api('GET', '/api/problems/1')).json;
    expect(r.content.starterPy).toBe('def twoSum(nums: list[int], target: int) -> list[int]:\n    pass\n');
    expect(r.problem.solvedIn).toEqual([]);
  });

  it('keeps one draft per language', async () => {
    await t.api('PUT', '/api/problems/1/draft', { language: 'typescript', code: '// ts draft', mode: 'practice' });
    await t.api('PUT', '/api/problems/1/draft', { language: 'python', code: '# py draft', mode: 'practice' });
    const drafts = (await t.api('GET', '/api/problems/1')).json.drafts as { language: string; code: string }[];
    expect(drafts.find((d) => d.language === 'typescript')?.code).toBe('// ts draft');
    expect(drafts.find((d) => d.language === 'python')?.code).toBe('# py draft');
  });

  it('solving in TypeScript then Python records both languages and the Python to-do count', async () => {
    const ts = (await t.api('POST', '/api/problems/1/submit', { language: 'typescript', code: TS_SOLUTION })).json;
    expect(ts.result.status).toBe('ACCEPTED');
    let row = (await t.api('GET', '/api/problems')).json.find((p: { id: number }) => p.id === 1);
    expect(row.solvedIn).toEqual(['typescript']);
    expect((await t.api('GET', '/api/dashboard')).json.languages).toEqual({ counts: { typescript: 1, javascript: 0, python: 0 }, pythonTodo: 1 });

    const py = (await t.api('POST', '/api/problems/1/submit', { language: 'python', code: PY_SOLUTIONS[1] })).json;
    expect(py.result.status).toBe('ACCEPTED');
    expect(py.result.isolation).toMatch(/bubblewrap/);
    row = (await t.api('GET', '/api/problems')).json.find((p: { id: number }) => p.id === 1);
    expect(row.solvedIn).toEqual(['typescript', 'python']);
    const dash = (await t.api('GET', '/api/dashboard')).json;
    expect(dash.languages).toEqual({ counts: { typescript: 1, javascript: 0, python: 1 }, pythonTodo: 0 });
    expect(dash.solvedUnique).toBe(1); // the same problem in two languages still counts once
    const subs = (await t.api('GET', '/api/problems/1/submissions')).json as { language: string }[];
    expect(subs.map((s) => s.language)).toEqual(expect.arrayContaining(['typescript', 'python']));
  });

  it('a failing Python run is diagnosed from its results and never marks the language solved', async () => {
    const r = (await t.api('POST', '/api/problems/2/submit', { language: 'python', code: 'def addTwoNumbers(l1, l2):\n    return l1\n' })).json;
    expect(r.result.status).toBe('WRONG_ANSWER');
    expect(Array.isArray(r.findings)).toBe(true);
    const row = (await t.api('GET', '/api/problems')).json.find((p: { id: number }) => p.id === 2);
    expect(row.solvedIn).toEqual([]);
  });

  it('runs custom input in Python', async () => {
    const r = (await t.api('POST', '/api/problems/1/run', { language: 'python', code: PY_SOLUTIONS[1], custom: [{ input: [[1, 2, 3, 4], 7] }] })).json;
    expect(r.result.results[0]).toMatchObject({ status: 'ran', actual: [2, 3] });
  });

  it('refuses tracing for Python and unknown languages', async () => {
    expect((await t.api('POST', '/api/problems/1/trace', { language: 'python', code: PY_SOLUTIONS[1], index: 0 })).status).toBe(409);
    expect((await t.api('POST', '/api/problems/1/run', { language: 'cobol', code: 'x' })).status).toBe(400);
  });

  it('accepts Python as the default language and reports the interpreter in /api/status', async () => {
    expect((await t.api('PUT', '/api/settings', { defaultLanguage: 'python' })).json.defaultLanguage).toBe('python');
    expect((await t.api('GET', '/api/status')).json.python).toEqual({ ok: true });
  });
});
