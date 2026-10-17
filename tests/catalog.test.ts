import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog/problems.ts';
import { ALL_DEFS } from '../catalog/src/index.ts';
import { buildSpec, buildStarter } from '../catalog/src/define.ts';
import { validateCatalog } from '../scripts/validate-catalog.ts';
import { loadContent } from '../server/core/catalog.ts';
import { runTests } from '../server/exec/run.ts';
import { TOPICS, TOPIC_QUOTA } from '../shared/types.ts';

describe('catalog manifest', () => {
  it('has exactly 200 unique, well-formed problems with the required topic distribution', () => {
    expect(validateCatalog()).toEqual([]);
    expect(new Set(CATALOG.map((p) => p.id)).size).toBe(200);
    for (const t of TOPICS) expect(CATALOG.filter((p) => p.topic === t)).toHaveLength(TOPIC_QUOTA[t]);
  });
  it('contains every problem ID the curriculum required', () => {
    const required = [1, 217, 242, 49, 347, 238, 36, 128, 14, 169, 121, 53, 152, 560, 88, 189, 283, 26, 27, 380, 125, 167, 15, 11, 42, 344, 977, 18, 16, 75, 151, 392, 3, 424, 567, 76, 239, 438, 209, 643, 1456, 1004, 713, 904, 20, 155, 150, 739, 853, 84, 232, 225, 496, 901, 71, 394, 704, 74, 875, 153, 33, 981, 4, 35, 278, 34, 69, 540, 206, 21, 141, 143, 19, 138, 2, 287, 146, 23, 25, 61, 226, 104, 100, 572, 110, 543, 102, 199, 1448, 98, 230, 235, 236, 105, 124, 297, 101, 112, 103, 108, 173, 450, 114, 222, 215, 1046, 703, 973, 621, 295, 355, 632, 78, 39, 46, 90, 40, 79, 131, 17, 51, 22, 77, 37, 208, 211, 212, 648, 200, 133, 695, 417, 130, 994, 207, 210, 261, 323, 684, 127, 743, 787, 1584, 269, 399, 1091, 56, 57, 435, 252, 253, 55, 45, 134, 846, 763, 406, 452, 70, 746, 198, 213, 5, 647, 91, 322, 518, 300, 1143, 139, 62, 63, 416, 494, 72, 115, 10, 97, 309, 188, 221, 516, 136, 191, 338, 190, 268, 371, 7, 202, 224, 32, 980, 968, 460];
    const have = new Set(CATALOG.map((p) => p.id));
    expect(required.filter((id) => !have.has(id))).toEqual([]);
    expect(new Set(required).size).toBe(required.length);
  });
  it('flags unverified metadata honestly', () => { expect(CATALOG.every((p) => p.metadata === 'unverified')).toBe(true); });
});

describe('problem content', () => {
  const content = loadContent();
  it('every catalog problem has a generated suite, and no stray suites exist', () => {
    expect(CATALOG.filter((p) => !content[String(p.id)]).map((p) => p.id)).toEqual([]);
    expect(Object.keys(content).length).toBe(200);
    expect(ALL_DEFS.length).toBe(200);
  });
  it.each(ALL_DEFS.map((d) => [d.id, CATALOG.find((p) => p.id === d.id)!.title, d] as const))('#%i %s: reference passes its suite; empty starter does not', async (id, _t, d) => {
    const c = content[String(id)]!;
    expect(c.tests.length).toBeGreaterThanOrEqual(3);
    expect(c.starter).toBe(buildStarter(d));
    expect(c.spec).toEqual(JSON.parse(JSON.stringify(buildSpec(d))));
    const refSrc = Array.isArray(d.ref) ? d.ref.map((f) => f.toString()).join('\n') : d.ref.toString();
    const ok = await runTests({ language: 'javascript', code: refSrc, spec: c.spec, tests: c.tests, limits: { perTestMs: 10000, totalMs: 60000, memoryMb: 1024, outputKb: 1024 } });
    expect(ok.status, ok.message).toBe('ACCEPTED');
    const stub = await runTests({ language: 'typescript', code: c.starter, spec: c.spec, tests: c.tests.slice(0, 3), typeCheck: false, limits: { perTestMs: 1000, totalMs: 5000 } });
    expect(stub.status).not.toBe('ACCEPTED');
  }, 120000);
});
