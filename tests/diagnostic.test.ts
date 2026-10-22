import { describe, expect, it } from 'vitest';
import vm from 'node:vm';
import { QUESTIONS, QUESTION_VIEWS, gradeDiagnostic } from '../server/learn/diagnostic.ts';

describe('diagnostic content', () => {
  it('ids are unique, answers are in range, and views do not leak answers', () => {
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
    for (const q of QUESTIONS) { expect(q.answer).toBeGreaterThanOrEqual(0); expect(q.answer).toBeLessThan(q.options.length); expect(new Set(q.options).size).toBe(q.options.length); }
    expect(JSON.stringify(QUESTION_VIEWS)).not.toContain('explanation');
    expect(QUESTION_VIEWS.every((q) => !('answer' in q))).toBe(true);
  });
  it('the "what does this print" answers match real execution', () => {
    const run = (code: string) => { const out: string[] = []; vm.runInNewContext(code, { console: { log: (...a: unknown[]) => out.push(a.map(String).join(" ")) } }); return out.join('\n'); };
    const check = (id: string, expectedOption: string, code?: string) => { const q = QUESTIONS.find((x) => x.id === id)!; expect(q.options[q.answer]).toBe(expectedOption); if (code) expect(run(code)).toBe(expectedOption); };
    check('trace-vars', '14', QUESTIONS.find((q) => q.id === 'trace-vars')!.code);
    check('string-plus', '53 8', QUESTIONS.find((q) => q.id === 'string-plus')!.code);
    check('loop-sum', '9', QUESTIONS.find((q) => q.id === 'loop-sum')!.code);
    check('missing-return', 'undefined', 'function double(a){ a.map((x)=>x*2); } console.log(double([1,2]))');
    check('out-of-range', 'undefined', 'console.log([10,20,30][3])');
    check('recursion-sum', '10', 'function f(n){ if(n===0) return 0; return n+f(n-1);} console.log(f(4))');
    let n = 0; for (let i = 2; i < 10; i += 3) n++; expect(QUESTIONS.find((q) => q.id === 'loop-count')!.options[QUESTIONS.find((q) => q.id === 'loop-count')!.answer]).toBe(String(n));
    expect(() => vm.runInNewContext('function g(n){ return n*g(n-1); } g(3)')).toThrow(/call stack/);
  });
  it('grading and the recommended start stage', () => {
    const all = Object.fromEntries(QUESTIONS.map((q) => [q.id, q.answer]));
    const perfect = gradeDiagnostic(all); expect(perfect.correct).toBe(perfect.total); expect(perfect.startStage).toBe(4);
    const none = gradeDiagnostic({}); expect(none.correct).toBe(0); expect(none.startStage).toBe(1);
    const stage1Wrong = gradeDiagnostic({ ...all, ...Object.fromEntries(QUESTIONS.filter((q) => q.stage === 1).map((q) => [q.id, (q.answer + 1) % q.options.length])) });
    expect(stage1Wrong.startStage).toBe(1);
    const stage3Wrong = gradeDiagnostic({ ...all, ...Object.fromEntries(QUESTIONS.filter((q) => q.stage === 3).map((q) => [q.id, (q.answer + 1) % q.options.length])) });
    expect(stage3Wrong.startStage).toBe(3); expect(stage3Wrong.advice).toContain('stage 2');
  });
});
