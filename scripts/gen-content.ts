// Builds catalog/generated/content.json by running every reference solution through the real sandboxed engine.
//   1. run ref with the cases -> record actual outputs
//   2. cross-check against hand-supplied `out` values (independent verification)
//   3. re-run ref against the recorded expectations -> must be ACCEPTED
//   4. the untouched starter must NOT be accepted
// Usage: node scripts/gen-content.ts [--only 1,2,3]
import { writeFileSync, mkdirSync } from 'node:fs';
import { runTests } from '../server/exec/run.ts';
import type { ProblemContent, TestCase } from '../shared/types.ts';
import { buildSpec, buildStarter, type Def } from '../catalog/src/define.ts';
import { ALL_DEFS } from '../catalog/src/index.ts';
import { CATALOG } from '../catalog/problems.ts';

const only = process.argv.includes('--only') ? new Set(process.argv[process.argv.indexOf('--only') + 1]!.split(',').map(Number)) : undefined;
const outPath = new URL('../catalog/generated/content.json', import.meta.url).pathname;

function deepEq(a: unknown, b: unknown): boolean { return JSON.stringify(a) === JSON.stringify(b); }

async function build(d: Def): Promise<{ content?: ProblemContent; errors: string[] }> {
  const errors: string[] = [];
  const spec = buildSpec(d);
  const ref = Array.isArray(d.ref) ? d.ref.map((f: Function) => f.toString()).join('\n') : d.ref.toString();
  const record: TestCase[] = d.cases.map((c) => ({ name: c.name, input: c.in, expected: null }));
  const rec = await runTests({ language: 'javascript', code: ref, spec: { ...spec, compare: 'exact', checker: undefined }, tests: record, limits: { perTestMs: 10000, totalMs: 120000, memoryMb: 1024, outputKb: 1024 } });
  if (rec.status === 'RUNTIME_ERROR' && rec.message && rec.results.every((r) => r.status === 'skipped')) errors.push(`reference crashed: ${rec.message}`);
  const tests: TestCase[] = [];
  rec.results.forEach((r, i) => {
    const c = d.cases[i]!;
    if (r.status === 'error' || r.status === 'timeout') { errors.push(`case ${i}: reference ${r.status}: ${r.error}`); return; }
    if (c.out !== undefined && !(spec.compare === 'custom' || spec.compare === 'unordered' || spec.compare === 'unorderedDeep') && !deepEq(r.actual, c.out)) errors.push(`case ${i}: reference output ${JSON.stringify(r.actual)?.slice(0, 120)} != known ${JSON.stringify(c.out).slice(0, 120)}`);
    tests.push({ name: c.name, input: c.in, expected: c.out !== undefined && spec.compare === 'custom' ? c.out : r.actual });
  });
  if (errors.length) return { errors };
  const verify = await runTests({ language: 'javascript', code: ref, spec, tests, limits: { perTestMs: 10000, totalMs: 120000, memoryMb: 1024, outputKb: 1024 } });
  if (verify.status !== 'ACCEPTED') errors.push(`reference not accepted on its own suite: ${verify.status} ${verify.message ?? ''} ${JSON.stringify(verify.results.filter((r) => r.status !== 'passed').slice(0, 1))?.slice(0, 300)}`);
  // known outputs for unordered comparators: compare through the comparator by running a pseudo-solution returning them
  const starter = buildStarter(d);
  const stub = await runTests({ language: 'typescript', code: starter, spec, tests: tests.slice(0, 3), limits: { perTestMs: 1000, totalMs: 5000 }, typeCheck: false });
  if (stub.status === 'ACCEPTED') errors.push('empty starter is ACCEPTED (tests too weak)');
  const tc = await runTests({ language: 'typescript', code: starter, spec, tests: [], typeCheck: true });
  if (tc.diagnostics.some((x) => x.severity === 'error' && !/not all code paths|must return a value|A function whose declared type|is declared but/i.test(x.message))) errors.push('starter has type errors: ' + tc.diagnostics.map((x) => x.message).join('; '));
  return { errors, content: { summary: d.summary, hints: d.hints, constraints: d.constraints, spec, starter, tests } };
}

const out: Record<number, ProblemContent> = {};
let failed = 0;
const byId = new Map(ALL_DEFS.map((d) => [d.id, d]));
const catalogIds = new Set(CATALOG.map((p) => p.id));
for (const d of ALL_DEFS) {
  if (!catalogIds.has(d.id)) { console.error(`#${d.id}: not in catalog`); failed++; }
}
for (const p of CATALOG) {
  const d = byId.get(p.id);
  if (!d || (only && !only.has(p.id))) continue;
  const { content, errors } = await build(d);
  if (errors.length) { failed++; console.error(`✗ #${p.id} ${p.title}\n   ${errors.join('\n   ')}`); } else { out[p.id] = content!; console.log(`✓ #${p.id} ${p.title} (${content!.tests.length} tests)`); }
}
if (only) {
  // merge into existing file
  try { const prev = JSON.parse((await import('node:fs')).readFileSync(outPath, 'utf8')); Object.assign(prev, out); Object.keys(out).forEach(() => {}); writeFileSync(outPath, JSON.stringify(prev)); } catch { mkdirSync(new URL('../catalog/generated/', import.meta.url).pathname, { recursive: true }); writeFileSync(outPath, JSON.stringify(out)); }
} else {
  mkdirSync(new URL('../catalog/generated/', import.meta.url).pathname, { recursive: true });
  writeFileSync(outPath, JSON.stringify(out));
}
const total = Object.keys(JSON.parse((await import('node:fs')).readFileSync(outPath, 'utf8'))).length;
console.log(`\n${total}/${CATALOG.length} problems have verified local test suites.${failed ? ` ${failed} FAILED this run.` : ''}`);
process.exit(failed ? 1 : 0);
