import { describe, expect, it } from 'vitest';
import { assessExplanation, AUTHORED_EXPLANATION_PROBLEMS } from '../shared/explain.ts';
import { collapse, diffLines, diffStats } from '../shared/diff.ts';

describe('diffLines', () => {
  it('detects additions, deletions and unchanged lines, and round-trips both texts', () => {
    const a = 'function f(x) {\n  return x + 1;\n}', b = 'function f(x) {\n  if (x < 0) return 0;\n  return x + 2;\n}';
    const d = diffLines(a, b);
    expect(d.filter((x) => x.type !== 'add').map((x) => x.text).join('\n')).toBe(a);
    expect(d.filter((x) => x.type !== 'del').map((x) => x.text).join('\n')).toBe(b);
    expect(diffStats(d)).toEqual({ added: 2, removed: 1, unchanged: 2 });
  });
  it('identical, empty and totally different inputs', () => {
    expect(diffStats(diffLines('a\nb', 'a\nb'))).toEqual({ added: 0, removed: 0, unchanged: 2 });
    expect(diffStats(diffLines('', 'x')).added).toBe(1);
    expect(diffStats(diffLines('a', 'b'))).toEqual({ added: 1, removed: 1, unchanged: 0 });
  });
  it('randomised: applying the diff always reproduces the new text', () => {
    let s = 7; const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let k = 0; k < 100; k++) {
      const mk = () => Array.from({ length: Math.floor(r() * 12) }, () => String.fromCharCode(97 + Math.floor(r() * 4))).join('\n');
      const a = mk(), b = mk(); const d = diffLines(a, b);
      expect(d.filter((x) => x.type !== 'del').map((x) => x.text).join('\n')).toBe(b); expect(d.filter((x) => x.type !== 'add').map((x) => x.text).join('\n')).toBe(a);
    }
  });
  it('collapses long unchanged stretches', () => {
    const a = Array.from({ length: 30 }, (_, i) => `l${i}`).join('\n'); const b = a.replace('l15', 'CHANGED');
    const c = collapse(diffLines(a, b), 2); expect(c.some((x) => x.type === 'skip')).toBe(true); expect(c.length).toBeLessThan(15);
  });
  it('refuses absurdly large inputs', () => { const big = 'x\n'.repeat(3000); expect(() => diffLines(big, big + 'y')).toThrow(RangeError); });
});

describe('explanation assessment', () => {
  const good = 'I keep a hash map of the numbers I have seen so far. For each number the partner is target minus that number, so I look it up in the map; because every pair is found when its second element is processed, one pass is enough. That is O(n) time and O(n) space. A single element has no pair.';
  it('accepts a complete explanation of Two Sum', () => { const a = assessExplanation(1, good); expect(a.complete).toBe(true); expect(a.authored).toBe(true); expect(a.review).toEqual([]); });
  it('names exactly what is missing and points to a review', () => {
    const a = assessExplanation(1, 'I loop over the array twice and compare the numbers until they add up, which is slow because it does a lot of work and checks every pair of numbers.');
    expect(a.complete).toBe(false); expect(a.checks.find((c) => c.id === 'lookup')!.ok).toBe(false);
    expect(a.missing.join(' ')).toContain('map/set'); expect(a.review.length).toBeGreaterThan(0);
  });
  it('too-short explanations are never complete, whatever the keywords', () => { expect(assessExplanation(1, 'hash map complement').complete).toBe(false); });
  it('problems without authored ideas use general checks and the technique, and say so', () => {
    const a = assessExplanation(217, 'I use a set to remember values because then each membership test is O(1), so the whole scan is linear. An empty array has no duplicates, so it returns false.', ['hashing']);
    expect(a.authored).toBe(false); expect(a.complete).toBe(true);
    const b = assessExplanation(217, 'I check every element against every other element, because that is the simplest way, and it is quadratic in the worst case with an empty array returning false.', ['hashing']);
    expect(b.complete).toBe(false); expect(b.checks.find((c) => c.id === 'technique')!.ok).toBe(false);
  });
  it('authored problems cover the ten guided problems', () => { expect(AUTHORED_EXPLANATION_PROBLEMS.sort((x, y) => x - y)).toEqual([1, 3, 20, 56, 70, 104, 121, 200, 206, 704]); });
});
