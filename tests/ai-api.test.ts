import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadAnalysisInput } from '../server/learn/analytics.ts';
import { startFakeOllama, type FakeOllama } from './fake-ollama.ts';
import { startTestServer } from './helpers.ts';

let T: Awaited<ReturnType<typeof startTestServer>>; let fake: FakeOllama; let base = '';
const WRONG = 'function twoSum(nums: number[], target: number): number[] { return [0, 1]; }';
const GOOD_TWO_SUM = 'function twoSum(nums: number[], target: number): number[] { const m = new Map<number, number>(); for (let i = 0; i < nums.length; i++) { const j = m.get(target - nums[i]); if (j !== undefined) return [j, i]; m.set(nums[i], i); } return []; }';
const GOOD_DUP = 'function containsDuplicate(nums: number[]): boolean { return new Set(nums).size !== nums.length; }';
const ai = (patch: Record<string, unknown>) => T.api('PUT', '/api/settings', { ai: patch });

interface Ev { t: string; [k: string]: any }
async function chat(body: Record<string, unknown>, opts: { abortAfterDeltas?: number } = {}): Promise<{ status: number; events: Ev[]; error?: any }> {
  const ac = new AbortController();
  const res = await fetch(`${base}/api/ai/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AlgoVault': '1' }, body: JSON.stringify(body), signal: ac.signal });
  if (!res.ok) return { status: res.status, events: [], error: await res.json() };
  const events: Ev[] = []; const reader = res.body!.getReader(); const dec = new TextDecoder(); let buf = ''; let deltas = 0;
  try {
    for (;;) {
      const r = await reader.read(); if (r.done) break; buf += dec.decode(r.value, { stream: true });
      let nl: number; while ((nl = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, nl); buf = buf.slice(nl + 1); if (!line.trim()) continue; const ev = JSON.parse(line) as Ev; events.push(ev); if (ev.t === 'delta' && ++deltas === opts.abortAfterDeltas) { ac.abort(); return { status: 200, events }; } }
    }
  } catch { /* aborted */ }
  return { status: 200, events };
}
const text = (r: { events: Ev[] }) => r.events.filter((e) => e.t === 'delta').map((e) => e.text).join('');
const done = (r: { events: Ev[] }) => r.events.find((e) => e.t === 'done')!.message;
const lastSystem = () => String([...fake.requests].reverse().find((q) => q.path === '/api/chat')!.body.messages[0].content);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  T = await startTestServer(); fake = await startFakeOllama();
  base = T.base;
});
afterAll(async () => { await fake.stop(); await T.stop(); });

describe('runtime status (real HTTP against a protocol-faithful fake of Ollama)', () => {
  it('reports an unreachable runtime honestly when nothing listens, without breaking the app', async () => {
    await ai({ endpoint: 'http://127.0.0.1:9', model: '' });
    const s = (await T.api('GET', '/api/ai/status')).json;
    expect(['runtime-missing', 'runtime-stopped', 'runtime-unreachable']).toContain(s.phase);
    expect(s.models).toEqual([]); expect(s.setup.length).toBeGreaterThan(2); expect(s.hardware.totalMemGb).toBeGreaterThan(0);
    expect((await T.api('GET', '/api/problems')).status).toBe(200); // core keeps working
    const c = await chat({ scope: 'concept', mode: 'concept', message: 'binary search', topic: 'binary search' });
    expect(c.status).toBe(409);
  });
  it('walks through no-model-selected -> model-not-downloaded -> ready', async () => {
    await ai({ endpoint: fake.endpoint, model: '' });
    expect((await T.api('GET', '/api/ai/status')).json.phase).toBe('no-model-selected');
    await ai({ model: 'llama3:8b' });
    const missing = (await T.api('GET', '/api/ai/status')).json; expect(missing.phase).toBe('model-not-downloaded'); expect(missing.selected.downloaded).toBe(false);
    await ai({ model: 'qwen2.5-coder:7b' });
    const ready = (await T.api('GET', '/api/ai/status')).json;
    expect(ready.phase).toBe('ready'); expect(ready.runtime.version).toBe('0.9.9-fake'); expect(ready.selected.details.contextLength).toBe(32768);
    expect(ready.models[0]).toMatchObject({ name: 'qwen2.5-coder:7b', loaded: true, parameterSize: '7.6B' }); expect(ready.recommendations.length).toBeGreaterThan(0);
  });
  it('reports no-models when the runtime has none', async () => {
    const empty = await startFakeOllama([]); await ai({ endpoint: empty.endpoint, model: 'x' });
    expect((await T.api('GET', '/api/ai/status')).json.phase).toBe('no-models'); await empty.stop();
    await ai({ endpoint: fake.endpoint, model: 'qwen2.5-coder:7b' });
  });
  it('refuses endpoints that are not on this computer', async () => {
    const r = await T.api('PUT', '/api/settings', { ai: { endpoint: 'http://192.168.1.20:11434' } });
    expect(r.status).toBe(400); expect(r.json.error).toMatch(/this computer/);
  });
  it('tests the connection with a real round trip, loads a model, and requires confirmation to download', async () => {
    fake.reply = () => 'OK';
    const t = (await T.api('POST', '/api/ai/test')).json; expect(t).toMatchObject({ ok: true, reply: 'OK', tokens: 42 }); expect(t.ms).toBeGreaterThanOrEqual(0);
    expect((await T.api('POST', '/api/ai/models/load', { model: 'qwen2.5-coder:7b' })).json.ok).toBe(true);
    const noConfirm = await T.api('POST', '/api/ai/models/pull', { model: 'qwen3:8b' }); expect(noConfirm.status).toBe(409); expect(noConfirm.json.code).toBe('confirm-needed');
    expect(fake.requests.some((q) => q.path === '/api/pull')).toBe(false);
    const res = await fetch(`${base}/api/ai/models/pull`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AlgoVault': '1' }, body: JSON.stringify({ model: 'qwen3:8b', confirm: true }) });
    const lines = (await res.text()).trim().split('\n').map((l) => JSON.parse(l)); expect(lines.some((l) => l.t === 'progress' && l.completed === 50)).toBe(true); expect(lines.at(-1).t).toBe('done');
  });
});

describe('chat: streaming, persistence, context', () => {
  it('streams a concept lesson, persists it, and sends only filtered context to the model', async () => {
    fake.reply = () => 'Binary search halves the range each step. Time: O(log n).'; fake.chatDelayMs = 0;
    const r = await chat({ scope: 'concept', mode: 'concept', message: 'Teach me binary search', topic: 'binary search', explain: 'beginner' });
    expect(r.events[0]!.t).toBe('start'); expect(r.events.filter((e) => e.t === 'delta').length).toBeGreaterThan(3);
    expect(text(r)).toBe('Binary search halves the range each step. Time: O(log n).'); expect(done(r).meta).toMatchObject({ model: 'qwen2.5-coder:7b', promptTokens: 321, outputTokens: 42 });
    const cur = (await T.api('GET', '/api/ai/conversations/current?scope=concept&topic=binary%20search')).json;
    expect(cur.messages.map((m: any) => m.role)).toEqual(['user', 'assistant']);
    const sys = lastSystem(); expect(sys).toContain('AlgoVault Mentor'); expect(sys).toContain('CONCEPT TEACHER'); expect(sys).toContain('Depth: beginner');
  });
  it('gives the model the problem, the learner\'s code, and the runner\'s real result, and flags unverified pass claims', async () => {
    await ai({ strictMode: false });
    await T.api('POST', '/api/problems/1/run', { language: 'typescript', code: WRONG, mode: 'practice' });
    fake.reply = () => 'Good news: all tests pass now. Check the loop.';
    const r = await chat({ scope: 'problem', problemId: 1, mode: 'debug', message: 'Why is my solution failing?', code: WRONG, language: 'typescript', includeTrace: true });
    const sys = lastSystem();
    expect(sys).toContain('Two Sum'); expect(sys).toContain('return [0, 1]'); expect(sys).toContain('WRONG_ANSWER'); expect(sys).toContain('on the code currently in the editor'); expect(sys).toContain('NOT confirmed');
    expect(sys).toContain('Execution trace'); // traced by the real sandbox
    expect(done(r).meta.warnings.map((w: any) => w.kind)).toContain('unverified-pass-claim');
    expect(r.events[0]!.context.ground).toMatch(/WRONG_ANSWER/);
  });
  it('tells the model when the editor has changed since the last run', async () => {
    fake.reply = () => 'Run it again.';
    await chat({ scope: 'problem', problemId: 1, mode: 'ask', message: 'Is it right?', code: WRONG + '\n// edited' });
    expect(lastSystem()).toContain('EARLIER code');
  });
  it('marks earlier replies as outdated once the code changes, so the model does not echo them', async () => {
    const lastChat = () => [...fake.requests].reverse().find((q) => q.path === '/api/chat')!.body.messages as { role: string; content: string }[];
    fake.reply = () => 'Your loop never checks the complement.';
    await chat({ scope: 'problem', problemId: 1, mode: 'ask', message: 'Why does it fail?', code: WRONG });
    await chat({ scope: 'problem', problemId: 1, mode: 'ask', message: 'Why does it fail?', code: WRONG });
    expect(lastChat().find((m) => m.role === 'assistant')!.content).not.toContain('OLDER'); // same code: history is used as is
    expect(lastSystem()).not.toContain('changed their code since your previous reply');
    await chat({ scope: 'problem', problemId: 1, mode: 'ask', message: 'Why does it fail?', code: GOOD_TWO_SUM });
    const msgs = lastChat();
    expect(msgs.filter((m) => m.role === 'assistant').every((m) => m.content.startsWith('[Written for an OLDER version'))).toBe(true);
    expect(lastSystem()).toContain('changed their code since your previous reply'); expect(lastSystem()).toContain('const m = new Map');
  });
  it('noHistory sends a one-shot question without earlier turns', async () => {
    fake.reply = () => 'Because of the off-by-one.';
    await chat({ scope: 'problem', problemId: 1, mode: 'ask', message: 'first', code: WRONG });
    await chat({ scope: 'problem', problemId: 1, mode: 'debug', message: 'Explain case 2', code: WRONG, noHistory: true });
    const msgs = [...fake.requests].reverse().find((q) => q.path === '/api/chat')!.body.messages as { role: string }[];
    expect(msgs.map((m) => m.role)).toEqual(['system', 'user']);
  });
  it('keeps conversations separate per problem and lets the learner export and delete them', async () => {
    fake.reply = () => 'Check duplicates with a Set.';
    await chat({ scope: 'problem', problemId: 217, mode: 'ask', message: 'Idea?', code: '' });
    const a = (await T.api('GET', '/api/ai/conversations?problemId=1')).json, b = (await T.api('GET', '/api/ai/conversations?problemId=217')).json;
    expect(a.length).toBe(1); expect(b.length).toBe(1); expect(a[0].id).not.toBe(b[0].id);
    const md = await fetch(`${base}/api/ai/conversations/${b[0].id}/export`); const mdText = await md.text();
    expect(mdText).toContain('Check duplicates with a Set.'); expect(md.headers.get('content-disposition')).toContain('.md');
    expect((await T.api('POST', `/api/ai/conversations/${b[0].id}/clear`, {})).status).toBe(200);
    expect((await T.api('GET', `/api/ai/conversations/${b[0].id}`)).json.messages).toEqual([]);
    expect((await T.api('DELETE', `/api/ai/conversations/${b[0].id}`)).status).toBe(200);
    expect((await T.api('GET', `/api/ai/conversations/${b[0].id}`)).status).toBe(404);
    expect((await T.api('DELETE', '/api/ai/conversations')).json.deleted).toBeGreaterThan(0);
    expect((await T.api('GET', '/api/ai/conversations')).json).toEqual([]);
  });
  it('does not store the assembled prompt, only the question and the answer', async () => {
    fake.reply = () => 'ok'; await chat({ scope: 'problem', problemId: 1, mode: 'ask', message: 'hello', code: WRONG });
    const rows = T.db.prepare('SELECT content, meta_json FROM ai_messages').all() as { content: string; meta_json: string }[];
    expect(rows.every((r) => !r.content.includes('GROUND_TRUTH') && !r.meta_json.includes('return [0, 1]'))).toBe(true);
  });
});

describe('failure handling', () => {
  it('cancelling stops generation upstream and keeps the partial reply', async () => {
    fake.chatDelayMs = 40; fake.reply = () => Array.from({ length: 60 }, (_, i) => `word${i} `); const before = fake.aborted;
    await T.api('DELETE', '/api/ai/conversations');
    const r = await chat({ scope: 'concept', mode: 'ask', message: 'long answer please', topic: 'x' }, { abortAfterDeltas: 3 });
    expect(r.events.some((e) => e.t === 'done')).toBe(false);
    await sleep(400); fake.chatDelayMs = 0;
    expect(fake.aborted).toBeGreaterThan(before);
    const cur = (await T.api('GET', '/api/ai/conversations/current?scope=concept&topic=x')).json;
    const partial = cur.messages.find((m: any) => m.role === 'assistant');
    expect(partial.meta.partial).toBe(true); expect(partial.content).toContain('word0'); expect(partial.content).not.toContain('word59');
  });
  it('surfaces model errors as a clear message and keeps the question', async () => {
    fake.failChatWith = { status: 500, error: 'model requires more system memory (12.0 GiB) than is available (8.0 GiB)' };
    const r = await chat({ scope: 'concept', mode: 'ask', message: 'will this fail?', topic: 'y' });
    const err = r.events.find((e) => e.t === 'error')!; expect(err.code).toBe('model-failed'); expect(err.message).toMatch(/more system memory/);
    fake.failChatWith = undefined;
    expect((await T.api('GET', '/api/ai/conversations/current?scope=concept&topic=y')).json.messages.map((m: any) => m.role)).toEqual(['user']);
    fake.midStreamError = 'llama runner process has terminated'; fake.reply = () => 'partial answer ';
    const m = await chat({ scope: 'concept', mode: 'ask', message: 'mid-stream failure', topic: 'y' });
    expect(m.events.find((e) => e.t === 'error')!.message).toMatch(/terminated/); fake.midStreamError = undefined;
  });
  it('retrying an unanswered question does not duplicate it', async () => {
    fake.failChatWith = { status: 500, error: 'boom' }; await chat({ scope: 'concept', mode: 'ask', message: 'retry me', topic: 'retry' }); fake.failChatWith = undefined;
    fake.reply = () => 'fine now'; await chat({ scope: 'concept', mode: 'ask', message: 'retry me', topic: 'retry' });
    expect((await T.api('GET', '/api/ai/conversations/current?scope=concept&topic=retry')).json.messages.map((m: any) => m.role)).toEqual(['user', 'assistant']);
  });
  it('reports a missing model and a stopped runtime before streaming', async () => {
    await ai({ model: 'ghost:1b' });
    const a = await chat({ scope: 'concept', mode: 'ask', message: 'hi', topic: 'z' }); expect(a.status).toBe(409); expect(a.error.code).toBe('model-missing');
    await ai({ model: 'qwen2.5-coder:7b', endpoint: 'http://127.0.0.1:9' });
    const b = await chat({ scope: 'concept', mode: 'ask', message: 'hi', topic: 'z' }); expect(b.status).toBe(409); expect(b.error.code).toBe('runtime-down');
    await ai({ endpoint: fake.endpoint });
  });
});

describe('progressive hints and Strict Learning Mode', () => {
  it('enforces the ladder, keeps code in replies, and records hint dependence', async () => {
    await ai({ strictMode: true }); await T.api('PUT', '/api/ai/hints/217', { strictPaused: false });
    fake.reply = () => 'Notice the output only depends on whether a value repeats.\n\n```ts\nconst s = new Set();\n```';
    const l3 = await chat({ scope: 'problem', problemId: 217, mode: 'hint', hintLevel: 3, message: '', code: '' });
    expect(l3.status).toBe(409); expect(l3.error.code).toBe('hint-locked'); expect(l3.error.error).toMatch(/one level at a time/);
    const l1 = await chat({ scope: 'problem', problemId: 217, mode: 'hint', hintLevel: 1, message: '', code: '' });
    const msg = done(l1); expect(msg.content).toContain('new Set'); expect(msg.meta.hintLevel).toBe(1); expect(msg.meta.warnings.map((w: any) => w.kind)).not.toContain('code-removed');
    expect(lastSystem()).toContain('LEVEL 1 - GENTLE NUDGE');
    const st = (await T.api('POST', '/api/ai/hints/217/status', { code: '' })).json;
    expect(st.state).toMatchObject({ hintsRequested: 1, maxLevel: 1 }); expect(st.levels.find((l: any) => l.level === 2).decision.ok).toBe(true); expect(st.levels.find((l: any) => l.level === 5).decision.ok).toBe(false);
  });
  it('asks for an approach before implementation help, then asks for confirmation before a full explanation', async () => {
    const code = 'function containsDuplicate(nums: number[]): boolean { return false; }';
    await T.api('PUT', '/api/ai/hints/217', { approach: 'I will remember each number I have seen in a set and return true when I meet one again.' });
    for (const level of [2, 3, 4]) expect((await chat({ scope: 'problem', problemId: 217, mode: 'hint', hintLevel: level, message: '', code })).status).toBe(200);
    const noConfirm = await chat({ scope: 'problem', problemId: 217, mode: 'hint', hintLevel: 5, message: '', code }); expect(noConfirm.error.code).toBe('confirm-needed');
    fake.reply = () => '```text\nseen = empty set\nfor x in nums: if x in seen return true\n```';
    const l5 = await chat({ scope: 'problem', problemId: 217, mode: 'hint', hintLevel: 5, confirmSolution: true, message: '', code }); expect(done(l5).content).toContain('seen = empty set');
    const st = (await T.api('POST', '/api/ai/hints/217/status', { code })).json.state; expect(st).toMatchObject({ maxLevel: 5, fullSolution: false });
    await chat({ scope: 'problem', problemId: 217, mode: 'hint', hintLevel: 6, confirmSolution: true, message: '', code });
    expect((await T.api('POST', '/api/ai/hints/217/status', { code })).json.state.fullSolution).toBe(true);
  });
  it('debug and review need a real attempt in strict mode, and strict mode can be paused', async () => {
    const r = await chat({ scope: 'problem', problemId: 49, mode: 'debug', message: 'help', code: '' }); expect(r.error.code).toBe('strict-needs-attempt');
    expect((await T.api('PUT', '/api/ai/hints/49', { strictPaused: true })).json.strictPaused).toBe(true);
    fake.reply = () => 'Looks like the key is wrong.';
    expect((await chat({ scope: 'problem', problemId: 49, mode: 'debug', message: 'help', code: '' })).status).toBe(200);
    await T.api('PUT', '/api/ai/hints/49', { strictPaused: false });
  });
  it('a failed or cancelled generation does not count as a hint', async () => {
    const before = (await T.api('POST', '/api/ai/hints/20/status', { code: '' })).json.state.hintsRequested;
    fake.failChatWith = { status: 500, error: 'boom' };
    await chat({ scope: 'problem', problemId: 20, mode: 'hint', hintLevel: 1, message: '', code: '' }); fake.failChatWith = undefined;
    expect((await T.api('POST', '/api/ai/hints/20/status', { code: '' })).json.state.hintsRequested).toBe(before);
  });
});

describe('skill model integration (deterministic evidence)', () => {
  it('marks later accepted solutions as hint-assisted, and credits transfer to a different problem solved alone', async () => {
    const sub = (id: number, code: string) => T.api('POST', `/api/problems/${id}/submit`, { language: 'typescript', code, mode: 'practice', usedHints: false });
    expect((await sub(217, GOOD_DUP)).json.result.status).toBe('ACCEPTED');
    expect((await T.api('GET', '/api/problems/217')).json.problem.status).toBe('solved_hints'); // AI hints were used on 217
    await sleep(15);
    expect((await sub(242, 'function isAnagram(s: string, t: string): boolean { if (s.length !== t.length) return false; const c = new Map<string, number>(); for (const ch of s) c.set(ch, (c.get(ch) ?? 0) + 1); for (const ch of t) { const n = c.get(ch); if (!n) return false; c.set(ch, n - 1); } return true; }')).json.result.status).toBe('ACCEPTED');
    const notes = loadAnalysisInput(T.db).labs!.map((l) => l.note);
    expect(notes.some((n) => /Solved Contains Duplicate after AI mentor help \(highest hint level 6, full explanation used\)/.test(n))).toBe(true);
    expect(notes.some((n) => /Transfer: after mentor help on Contains Duplicate, solved Valid Anagram/.test(n))).toBe(true);
    const lab = loadAnalysisInput(T.db).labs!.find((l) => l.note.startsWith('Solved Contains Duplicate after'))!; expect(lab.value).toBe(0.3);
  });
  it('credits a complexity claim only when it matches the static analysis, and says the analysis is heuristic', async () => {
    const code = 'function f(nums: number[]) { const seen = new Set<number>(); for (const x of nums) { if (seen.has(x)) return true; seen.add(x); } return false; }';
    const good = (await T.api('POST', '/api/ai/complexity/claim', { problemId: 217, code, timeClaim: 'O(n)', spaceClaim: 'O(n)' })).json;
    expect(good).toMatchObject({ verdict: 'consistent', time: 'consistent', space: 'consistent' }); expect(good.note).toMatch(/heuristic/);
    const bad = (await T.api('POST', '/api/ai/complexity/claim', { code, timeClaim: 'O(n^2)', spaceClaim: '' })).json; expect(bad.verdict).toBe('disagrees');
    expect(loadAnalysisInput(T.db).labs!.filter((l) => l.note.includes('complexity claim')).length).toBe(1);
  });
});

describe('visualization plans', () => {
  it('turns valid model JSON into a validated plan and rejects invalid ones', async () => {
    fake.reply = () => JSON.stringify({ kind: 'ds', structure: 'hashmap', ops: [{ op: 'put', args: ['2', '0'] }, { op: 'get', args: ['2'] }], narration: ['store 2 at index 0', 'look it up'] });
    const ok = await chat({ scope: 'problem', problemId: 1, mode: 'visual', message: 'show how a hash map solves two sum', code: '' });
    expect(ok.events.some((e) => e.t === 'delta')).toBe(false); expect(done(ok).meta.plan.kind).toBe('ds');
    expect((fake.requests.filter((q) => q.path === '/api/chat').at(-1)!.body.format as any).type).toBe('object'); // structured output requested
    fake.reply = () => JSON.stringify({ kind: 'ds', structure: 'stack', ops: [{ op: 'pop', args: [] }], narration: [] });
    const bad = await chat({ scope: 'problem', problemId: 1, mode: 'visual', message: 'pop an empty stack', code: '' });
    expect(done(bad).meta.plan).toBeUndefined(); expect(done(bad).content).toMatch(/could not produce a valid/);
    fake.reply = () => 'Sure! First you create a hash map...';
    expect(done(await chat({ scope: 'problem', problemId: 1, mode: 'visual', message: 'again', code: '' })).meta.plan).toBeUndefined();
  });
});

describe('verified challenge generation', () => {
  const def = (over: Record<string, unknown> = {}) => ({
    title: 'Sum of evens', statement: 'Given an array of integers, return the sum of all even numbers in it. Return 0 for an empty array.', fn: 'sumEvens', params: [{ name: 'nums', type: 'number[]' }], returns: 'number',
    constraints: { maxLength: 100, minValue: -100, maxValue: 100, notes: [] },
    tests: [[[1, 2, 3, 4], 6], [[], 0], [[7], 0], [[-2, -4, 5], -6], [[2, 2, 2], 6], [[0, 1], 0]].map(([input, expected], i) => ({ input: [input], expected, example: i < 2 })),
    reference: 'function sumEvens(nums) { let s = 0; for (const x of nums) if (x % 2 === 0) s += x; return s; }', bruteForce: 'function sumEvens(nums) { return nums.filter((x) => x % 2 === 0).reduce((a, b) => a + b, 0); }',
    difficulty: 'Easy', skills: ['array traversal'], hints: ['Look at each element once.', 'What decides whether an element counts?', 'Keep a running total.'], explanation: 'Single pass, O(n).', expectedComplexity: 'O(n)', ...over });
  it('accepts a problem only after reference and brute force both reproduce every expected output in the sandbox', async () => {
    fake.reply = () => JSON.stringify(def());
    const r = (await T.api('POST', '/api/ai/challenges/generate', { kind: 'similar', problemId: 217 })).json;
    expect(r.failed).toBeUndefined(); expect(r.attempts).toBe(1);
    expect(r.checks.filter((c: any) => /reproduces expected/.test(c.check)).every((c: any) => c.passed)).toBe(true);
    const v = r.challenge; expect(v.examples.length).toBe(2); expect(JSON.stringify(v)).not.toContain('nums.filter'); expect(JSON.stringify(v)).not.toContain('reduce'); expect(v.explanation).toBeNull(); expect(v.hints).toEqual([]);
    const bad = (await T.api('POST', `/api/ai/challenges/${v.id}/run`, { language: 'typescript', code: 'function sumEvens(nums: number[]): number { return 0; }' })).json; expect(bad.status).toBe('WRONG_ANSWER');
    expect((await T.api('GET', `/api/ai/challenges/${v.id}`)).json.solvedAt).toBeNull();
    const good = (await T.api('POST', `/api/ai/challenges/${v.id}/run`, { language: 'typescript', code: 'function sumEvens(nums: number[]): number { let s = 0; for (const x of nums) if (x % 2 === 0) s += x; return s; }' })).json; expect(good.status).toBe('ACCEPTED');
    const rv = (await T.api('POST', `/api/ai/challenges/${v.id}/reveal`, {})).json; expect(rv.hints.length).toBe(1);
    expect((await T.api('GET', `/api/ai/challenges/${v.id}`)).json.solvedAt).not.toBeNull();
    expect(loadAnalysisInput(T.db).labs!.some((l) => /verified AI-generated challenge "Sum of evens"/.test(l.note))).toBe(true);
  });
  it('rejects wrong expected values, malformed definitions, ambiguity and constraint violations (after retrying with the reasons)', async () => {
    const cases: [string, Record<string, unknown>, RegExp][] = [
      ['wrong expected value', { tests: def().tests.map((t, i) => (i === 3 ? { ...t, expected: -5 } : t)) }, /fails its own tests/],
      ['brute force disagrees', { bruteForce: 'function sumEvens(nums) { return nums.length; }' }, /independent brute force/],
      ['ambiguous statement', { statement: 'Return the sum of the even numbers; any valid answer is accepted if several exist.' }, /ambiguity/],
      ['value outside stated constraints', { constraints: { maxLength: 100, minValue: 0, maxValue: 100, notes: [] } }, /constraints vs tests/],
      ['too few tests', { tests: def().tests.slice(0, 3) }, /test count/],
      ['hint with code', { hints: ['Use `return nums.filter(x => x % 2 === 0)`;', 'second', 'third'] }, /hints/],
    ];
    for (const [name, over, re] of cases) {
      fake.reply = () => JSON.stringify(def(over)); const before = fake.requests.filter((q) => q.path === '/api/chat').length;
      const r = (await T.api('POST', '/api/ai/challenges/generate', { kind: 'harder' })).json;
      expect(r.failed, name).toBe(true); expect(r.reasons.join(' '), name).toMatch(re);
      expect(fake.requests.filter((q) => q.path === '/api/chat').length - before, name).toBe(2);
    }
    fake.reply = () => 'I cannot do that'; expect((await T.api('POST', '/api/ai/challenges/generate', { kind: 'easier' })).json.failed).toBe(true);
    expect((await T.api('GET', '/api/ai/challenges')).json.length).toBe(1); // nothing rejected was stored
  });
});

describe('backup and restore include mentor data', () => {
  it('exports conversations and hint state', async () => {
    const ex = (await T.api('GET', '/api/export')).json; expect(Array.isArray(ex.tables.ai_messages)).toBe(true); expect(ex.tables.ai_hint_state.length).toBeGreaterThan(0); expect(ex.tables.ai_challenges.length).toBe(1);
  });
});
