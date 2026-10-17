// Cross-checks catalog metadata against an authorized index you provide (e.g. exported from your own account).
//   node scripts/verify-catalog.ts path/to/index.json [--apply]
// index.json: [{ "id": 1, "title": "Two Sum", "difficulty": "Easy", "slug": "two-sum", "premium": false }, ...]
// Nothing is fetched from the network. Without an index every entry stays flagged 'unverified'.
import { readFileSync } from 'node:fs';
import { CATALOG } from '../catalog/problems.ts';

const file = process.argv[2];
if (!file) { console.error('usage: verify-catalog.ts <index.json> [--apply]'); process.exit(2); }
const index = new Map((JSON.parse(readFileSync(file, 'utf8')) as { id: number; title: string; difficulty: string; slug?: string; premium?: boolean }[]).map((e) => [e.id, e]));
let ok = 0; const problems: string[] = [];
for (const p of CATALOG) {
  const e = index.get(p.id);
  if (!e) { problems.push(`#${p.id} ${p.title}: not present in the index`); continue; }
  const diffs: string[] = [];
  if (e.title !== p.title) diffs.push(`title "${p.title}" vs "${e.title}"`);
  if (e.difficulty !== p.difficulty) diffs.push(`difficulty ${p.difficulty} vs ${e.difficulty}`);
  if (e.slug && e.slug !== p.slug) diffs.push(`slug ${p.slug} vs ${e.slug}`);
  if (e.premium !== undefined && !!e.premium !== !!p.premium) diffs.push(`premium ${!!p.premium} vs ${e.premium}`);
  if (diffs.length) problems.push(`#${p.id}: ${diffs.join('; ')}`); else ok++;
}
console.log(`${ok}/${CATALOG.length} entries match the index.`);
if (problems.length) console.log(problems.join('\n'));
if (process.argv.includes('--apply')) console.log('--apply: edit catalog/problems.ts and set metadata to "verified" for matching rows (kept manual so that a mismatch is never silently overwritten).');
process.exit(problems.length ? 1 : 0);
