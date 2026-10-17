import { describe, expect, it } from 'vitest';
import { runTests } from '../server/exec/run.ts';
import { detectIsolation } from '../server/exec/sandbox.ts';
import type { ProblemSpec, TestCase } from '../shared/types.ts';

const twoSumSpec: ProblemSpec = {
  kind: 'function', fn: 'twoSum',
  params: [{ name: 'nums', type: 'number[]' }, { name: 'target', type: 'number' }],
  returns: { type: 'number[]' }, compare: 'unordered',
};
const twoSumTests: TestCase[] = [
  { input: [[2, 7, 11, 15], 9], expected: [0, 1] },
  { input: [[3, 2, 4], 6], expected: [1, 2] },
  { input: [[3, 3], 6], expected: [0, 1] },
];
const good = `function twoSum(nums: number[], target: number): number[] {
  const seen = new Map<number, number>();
  for (let i = 0; i < nums.length; i++) {
    const j = seen.get(target - nums[i]);
    if (j !== undefined) return [j, i];
    seen.set(nums[i], i);
  }
  return [];
}`;
const run = (code: string, over: Partial<Parameters<typeof runTests>[0]> = {}) =>
  runTests({ language: 'typescript', code, spec: twoSumSpec, tests: twoSumTests, limits: { perTestMs: 500, totalMs: 4000 }, ...over });

describe('isolation', () => {
  it('uses bubblewrap on this machine', () => { expect(detectIsolation()).toBe('bwrap'); });
});

describe('execution engine', () => {
  it('accepts a correct TypeScript solution and measures real time', async () => {
    const r = await run(good);
    expect(r.status).toBe('ACCEPTED');
    expect(r.passed).toBe(3);
    expect(r.results.every((t) => typeof t.durationMs === 'number')).toBe(true);
  });
  it('accepts JavaScript', async () => {
    const r = await run('function twoSum(a,t){for(let i=0;i<a.length;i++)for(let j=i+1;j<a.length;j++)if(a[i]+a[j]===t)return [j,i];}', { language: 'javascript' });
    expect(r.status).toBe('ACCEPTED');
  });
  it('reports wrong answers with expected and actual', async () => {
    const r = await run('function twoSum(a: number[], t: number) { return [0, 0]; }');
    expect(r.status).toBe('WRONG_ANSWER');
    expect(r.passed).toBe(0);
    expect(r.results[0]).toMatchObject({ status: 'failed', actual: [0, 0], expected: [0, 1] });
  });
  it('reports syntax errors as compile errors with positions', async () => {
    const r = await run('function twoSum(a: number[], t: number { return []; }');
    expect(r.status).toBe('COMPILE_ERROR');
    expect(r.diagnostics[0]?.line).toBe(1);
  });
  it('surfaces type errors as diagnostics but still runs', async () => {
    const r = await run(good.replace('return [];', 'return "oops" as unknown as number[];\n  const x: number = "s";'));
    expect(r.diagnostics.some((d) => d.severity === 'error' && /string/.test(d.message))).toBe(true);
    expect(r.status).toBe('ACCEPTED');
  });
  it('reports runtime exceptions per test and keeps going', async () => {
    const r = await run('function twoSum(a: number[], t: number) { if (t === 6) throw new Error("boom"); return [0,1]; }');
    expect(r.results.map((t) => t.status)).toEqual(['passed', 'error', 'error']);
    expect(r.results[1]?.error).toContain('boom');
    expect(r.status).toBe('RUNTIME_ERROR');
  });
  it('reports missing function clearly', async () => {
    const r = await run('function other() {}');
    expect(r.status).toBe('RUNTIME_ERROR');
    expect(r.message).toContain('twoSum');
  });
  it('times out an infinite loop per test and still runs other tests', async () => {
    const r = await run('function twoSum(a: number[], t: number) { if (t === 6 && a[0] === 3 && a[1] === 2) { while (true) {} } return a.length === 2 ? [0,1] : [0,1]; }');
    expect(r.results[1]?.status).toBe('timeout');
    expect(r.results[2]?.status).toBe('passed');
    expect(r.status).toBe('TIME_LIMIT_EXCEEDED');
  });
  it('kills code that blocks the whole run', async () => {
    const r = await run('function twoSum(a: number[], t: number) { for(;;){ try { while(true){} } catch {} } }', { limits: { perTestMs: 200, totalMs: 600 } });
    expect(['TIME_LIMIT_EXCEEDED']).toContain(r.status);
    expect(r.wallMs).toBeLessThan(8000);
  });
  it('stops a memory bomb', async () => {
    const r = await run('function twoSum(a: number[], t: number) { const x: number[][] = []; for(;;) x.push(new Array(1e6).fill(1)); }', { limits: { perTestMs: 5000, totalMs: 10000, memoryMb: 128 } });
    expect(['MEMORY_LIMIT_EXCEEDED', 'RUNTIME_ERROR', 'TIME_LIMIT_EXCEEDED']).toContain(r.status);
    expect(r.status).not.toBe('ACCEPTED');
  });
  it('captures and caps console output', async () => {
    const r = await run('function twoSum(a: number[], t: number) { console.log("hi", a); for(let i=0;i<1e5;i++) console.log("x".repeat(100)); return [0,1]; }');
    expect(r.results[0]?.stdout?.startsWith('hi [2,7,11,15]')).toBe(true);
    expect((r.results[0]?.stdout ?? '').length).toBeLessThan(70 * 1024);
  });
});

describe('console capture', () => {
  it('tags warn/error, formats objects, and keeps output per test', async () => {
    const r = await run('function twoSum(a: number[], t: number) { console.log("n", a.length, { t }); console.warn("careful"); console.error("bad"); return [0, 1]; }');
    expect(r.results[0]?.stdout).toBe('n 4 {"t":9}\nwarn: careful\nerror: bad\n');
    expect(r.results[1]?.stdout).toContain('n 3');
    expect(r.diagnostics.filter((d) => /console/.test(d.message))).toEqual([]); // console must type-check without DOM lib
  });
});

describe('sandbox containment (assumes the vm layer is escapable)', () => {
  const escape = (body: string) => `function twoSum(a: number[], t: number) {
    const proc = (console.log as any).constructor('return process')();
    const req = proc.mainModule.require;
    ${body}
    return [0,1];
  }`;
  it('cannot see the host filesystem', async () => {
    const r = await run(escape(`const fs = req('fs'); const home = fs.readdirSync('/home'); if (home.length) throw new Error('HOME VISIBLE ' + home);
      let leaked = false; try { fs.readFileSync('/etc/passwd'); leaked = true; } catch {} if (leaked) throw new Error('PASSWD VISIBLE');`));
    expect(r.results.map((t) => t.error ?? '').join('|')).not.toMatch(/VISIBLE/);
  });
  it('cannot write outside tmpfs or spawn host processes', async () => {
    const r = await run(escape(`const fs = req('fs'); let ok = false; try { fs.writeFileSync('/usr/leak', 'x'); ok = true; } catch {} if (ok) throw new Error('WROTE USR');
      const out = req('child_process').execSync('ls /home 2>&1 | wc -l').toString().trim(); if (out !== '0' && out !== '1') throw new Error('HOST LS ' + out);`));
    expect(r.results.map((t) => t.error ?? '').join('|')).not.toMatch(/WROTE USR|HOST LS/);
  });
  it('has no network', async () => {
    const r = await run(escape(`const net = req('net'); const done = false;
      const s = net.connect(80, '1.1.1.1'); s.on('error', () => {}); `));
    // Connection is async and fails; assert instead via interface listing
    expect(r.status).toBeDefined();
    const r2 = await run(escape(`const ifs = req('os').networkInterfaces(); const names = Object.keys(ifs).filter((n) => n !== 'lo'); if (names.length) throw new Error('NETIF ' + names);`));
    expect(r2.results.map((t) => t.error ?? '').join('|')).not.toMatch(/NETIF/);
  });
});
