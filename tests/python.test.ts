import { describe, expect, it } from 'vitest';
import { getContent, loadContent } from '../server/core/catalog.ts';
import { runTests } from '../server/exec/run.ts';
import { pythonAvailable } from '../server/exec/sandbox.ts';
import { pythonStarter, pyType } from '../server/exec/python-starter.ts';
import type { ProblemContent, ProblemSpec, TestCase } from '../shared/types.ts';
import { PY_SOLUTIONS } from './python-solutions.ts';

const LIMITS = { perTestMs: 10_000, totalMs: 120_000, memoryMb: 512, outputKb: 256 };
const py = (code: string, spec: ProblemSpec, tests: TestCase[], limits: Partial<typeof LIMITS> = {}) => runTests({ language: 'python', code, spec, tests, limits: { ...LIMITS, ...limits } });
const inline: ProblemSpec = { kind: 'function', fn: 'f', params: [{ name: 'xs', type: 'number[]' }], returns: { type: 'number' }, compare: 'exact' };
const one = (code: string, input: unknown = [[1, 2, 3]], expected: unknown = 6, spec: ProblemSpec = inline, limits: Partial<typeof LIMITS> = { perTestMs: 1000, totalMs: 6000, memoryMb: 128 }) => py(code, spec, [{ input, expected }], limits);

describe('python sandbox availability', () => {
  it('is available on this machine', () => { expect(pythonAvailable()).toEqual({ ok: true }); });
});

describe('python engine: verdicts', () => {
  it('accepts a correct solution, with type hints and typing names pre-imported', async () => {
    const r = await one('def f(xs: List[int]) -> int:\n    return sum(xs)\n');
    expect(r.status).toBe('ACCEPTED');
    expect(r.passed).toBe(1);
    expect(r.isolation).toMatch(/bubblewrap/);
  });
  it('accepts a LeetCode-style class Solution', async () => {
    expect((await one('class Solution:\n    def f(self, xs):\n        return sum(xs)\n')).status).toBe('ACCEPTED');
  });
  it('accepts tuples, sets and floats equal to the expected JSON', async () => {
    expect((await one('def f(xs):\n    return (1, 2)\n', [[0]], [1, 2], { ...inline, returns: { type: 'number[]' } })).status).toBe('ACCEPTED');
    expect((await one('def f(xs):\n    return {3, 1, 2}\n', [[0]], [1, 2, 3], { ...inline, returns: { type: 'number[]' } })).status).toBe('ACCEPTED');
    expect((await one('def f(xs):\n    return 6.0\n')).status).toBe('ACCEPTED');
  });
  it('does not confuse True with 1', async () => {
    const r = await one('def f(xs):\n    return True\n', [[0]], 1);
    expect(r.status).toBe('WRONG_ANSWER');
  });
  it('reports wrong answers with the actual value', async () => {
    const r = await one('def f(xs):\n    return 5\n');
    expect(r.status).toBe('WRONG_ANSWER');
    expect(r.results[0]).toMatchObject({ status: 'failed', actual: 5, expected: 6 });
  });
  it('reports syntax errors as COMPILE_ERROR with a line number', async () => {
    const r = await one('def f(xs)\n    return 1\n');
    expect(r.status).toBe('COMPILE_ERROR');
    expect(r.diagnostics[0]).toMatchObject({ severity: 'error', line: 1 });
  });
  it('reports runtime errors with the learner line', async () => {
    const r = await one('def f(xs):\n    return xs[10]\n');
    expect(r.status).toBe('RUNTIME_ERROR');
    expect(r.results[0]!.error).toMatch(/IndexError: list index out of range[\s\S]*line 2, in f/);
  });
  it('captures print output per test', async () => {
    const r = await one('def f(xs):\n    print("hello", xs)\n    return 6\n');
    expect(r.results[0]!.stdout).toBe('hello [1, 2, 3]\n');
  });
  it('fails clearly when the function is missing, and when top-level code raises', async () => {
    expect((await one('x = 1\n')).message).toMatch(/Could not find function "f"/);
    expect((await one('raise ValueError("boom")\n')).message).toMatch(/Error while loading your code: ValueError: boom/);
  });
  it('times out an infinite loop, even one that swallows exceptions', async () => {
    const r = await one('def f(xs):\n    while True:\n        try:\n            while True: pass\n        except Exception:\n            pass\n', undefined, undefined, undefined, { perTestMs: 300, totalMs: 3000, memoryMb: 128 });
    expect(r.status).toBe('TIME_LIMIT_EXCEEDED');
  });
  it('maps an allocation bomb to MEMORY_LIMIT_EXCEEDED', async () => {
    const r = await one('def f(xs):\n    return len([0] * (10 ** 10))\n');
    expect(r.status).toBe('MEMORY_LIMIT_EXCEEDED');
  });
  it('reports runaway recursion as a RecursionError', async () => {
    expect((await one('def f(xs):\n    return f(xs)\n')).results[0]!.error).toMatch(/RecursionError/);
  });
  it('has no network and no host filesystem', async () => {
    const net = await one('import socket\ndef f(xs):\n    socket.create_connection(("1.1.1.1", 53), 1)\n    return 6\n');
    expect(net.results[0]!.status).toBe('error');
    const fs = await one('import os\ndef f(xs):\n    return sorted(os.listdir("/"))\n', [[0]], null, { ...inline, compare: 'exact', returns: { type: 'string[]' } });
    expect(fs.results[0]!.actual).not.toContain('home');
  });
  it('cannot forge a result record without the nonce', async () => {
    const r = await one('def f(xs):\n    print("{\\"t\\": \\"done\\"}")\n    return 5\n');
    expect(r.status).toBe('WRONG_ANSWER');
  });
});

describe('python engine: reference solutions pass the real suites', () => {
  for (const [id, code] of Object.entries(PY_SOLUTIONS)) {
    const c = getContent(Number(id))!;
    it(`#${id} ${c.spec.fn} (${c.spec.kind}, ${c.spec.compare})`, async () => {
      const r = await py(code, c.spec, c.tests);
      const bad = r.results.filter((t) => t.status !== 'passed').slice(0, 2).map((t) => ({ name: t.name, status: t.status, error: t.error, actual: JSON.stringify(t.actual)?.slice(0, 120), expected: JSON.stringify(t.expected)?.slice(0, 120) }));
      expect({ status: r.status, message: r.message, bad }).toEqual({ status: 'ACCEPTED', message: undefined, bad: [] });
    }, 120_000);
  }
});

describe('python engine: whole catalog', () => {
  const all = Object.entries(loadContent()) as [string, ProblemContent][];

  it('every Python starter is valid Python that the harness can load, with no setup errors', async () => {
    const problems: string[] = [];
    for (const [id, c] of all) {
      const starter = pythonStarter(c);
      const r = await py(starter, c.spec, c.tests.slice(0, 4), { perTestMs: 3000 });
      const setup = r.results.find((t) => t.error?.startsWith('Test setup failed'));
      if (r.status === 'COMPILE_ERROR' || r.status === 'INTERNAL_ERROR' || /Could not find|Error while loading/.test(r.message ?? '') || setup) problems.push(`#${id}: ${r.status} ${r.message ?? ''} ${setup?.error ?? ''} ${JSON.stringify(r.diagnostics)}`);
      if (r.status === 'ACCEPTED') problems.push(`#${id}: untouched starter was accepted`);
    }
    expect(problems).toEqual([]);
  }, 600_000);

  it('an oracle that returns the stored expected answer is accepted on every adapter-free function problem', async () => {
    let checked = 0;
    const problems: string[] = [];
    for (const [id, c] of all) {
      const s = c.spec;
      if (s.kind !== 'function' || s.params.some((p) => p.adapter)) continue;
      const table = Buffer.from(JSON.stringify(c.tests.map((t) => [t.input, t.expected]))).toString('base64');
      const ip = s.inplace;
      const params = s.params.map((p) => p.name).join(', ');
      const build = s.returns.adapter === 'tree' ? 'build_tree(ans)' : s.returns.adapter === 'list' ? 'build_list(ans)' : s.returns.adapter === 'nodeVal' ? null : 'ans';
      if (build === null) continue;
      const body = ip !== undefined
        ? (s.prefixOfReturn ? `    k, prefix = ans\n    ${s.params[ip]!.name}[:len(prefix)] = prefix\n    return k\n` : `    ${s.params[ip]!.name}[:] = ans\n`)
        : `    return ${build}\n`;
      const code = `import base64, json
_T = {json.dumps(i): e for i, e in json.loads(base64.b64decode('${table}'))}
def build_list(a):
    h = None
    for v in reversed(a):
        h = ListNode(v, h)
    return h
def build_tree(a):
    if not a:
        return None
    root = TreeNode(a[0]); q = [root]; i = 1
    for n in q:
        if i < len(a) and a[i] is not None:
            n.left = TreeNode(a[i]); q.append(n.left)
        i += 1
        if i < len(a) and a[i] is not None:
            n.right = TreeNode(a[i]); q.append(n.right)
        i += 1
    return root
def ${s.fn}(${params}):
    ans = _T[json.dumps([${params}])]
${body}`;
      const r = await py(code, s, c.tests, { perTestMs: 10_000 });
      checked++;
      if (r.status !== 'ACCEPTED') problems.push(`#${id} ${s.fn}: ${r.status} ${r.message ?? ''} ${JSON.stringify(r.results.filter((t) => t.status !== 'passed')[0])?.slice(0, 300)}`);
    }
    expect(checked).toBeGreaterThan(100);
    expect(problems).toEqual([]);
  }, 900_000);
});

describe('python starters', () => {
  const c = (id: number) => getContent(id)!;
  it('renders plain functions with builtin generics', () => {
    expect(pythonStarter(c(1))).toBe('def twoSum(nums: list[int], target: int) -> list[int]:\n    pass\n');
  });
  it('renders linked-list problems with Optional and the ListNode note', () => {
    const s = pythonStarter(c(2));
    expect(s).toMatch(/^from typing import Optional\n/);
    expect(s).toContain('# class ListNode:');
    expect(s).toContain('def addTwoNumbers(l1: Optional[ListNode], l2: Optional[ListNode]) -> Optional[ListNode]:');
  });
  it('renders design problems as a class with __init__', () => {
    expect(pythonStarter(c(146))).toBe('class LRUCache:\n    def __init__(self, capacity: int):\n        pass\n\n    def get(self, key: int) -> int:\n        pass\n\n    def put(self, key: int, value: int) -> None:\n        pass\n');
  });
  it('uses float only where the suite feeds fractions', () => {
    expect(pythonStarter(c(4))).toContain('-> float:');
    expect(pythonStarter(c(1))).not.toContain('float');
  });
  it('maps callbacks and renames Python keywords', () => {
    expect(pythonStarter(c(278))).toContain('isBadVersion: Callable[[int], bool]');
    expect(pyType('(a: number) => boolean', { float: false, used: new Set() })).toBe('Callable[[int], bool]');
    const kw = pythonStarter({ ...c(1), starter: 'function f(from: number, lambda: string): void {\n  \n}\n', spec: { ...c(1).spec, fn: 'f' } });
    expect(kw).toContain('def f(from_: int, lambda_: str) -> None:');
  });
});
