import { CATALOG } from '../catalog/problems.ts';
import { TOPICS, TOPIC_QUOTA } from '../shared/types.ts';

export function validateCatalog(): string[] {
  const errors: string[] = [];
  if (CATALOG.length !== 200) errors.push(`Expected 200 problems, found ${CATALOG.length}`);
  const ids = new Set<number>();
  const slugs = new Set<string>();
  for (const p of CATALOG) {
    if (!Number.isInteger(p.id) || p.id < 1) errors.push(`Bad id ${p.id}`);
    if (ids.has(p.id)) errors.push(`Duplicate id ${p.id} (${p.title})`);
    ids.add(p.id);
    if (slugs.has(p.slug)) errors.push(`Duplicate slug ${p.slug}`);
    slugs.add(p.slug);
    if (!p.title.trim()) errors.push(`Empty title for ${p.id}`);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug)) errors.push(`Bad slug "${p.slug}" for ${p.id}`);
    try {
      const u = new URL(p.url);
      if (u.protocol !== 'https:' || u.hostname !== 'leetcode.com' || u.pathname !== `/problems/${p.slug}/`) errors.push(`Bad url for ${p.id}: ${p.url}`);
    } catch { errors.push(`Invalid url for ${p.id}`); }
    if (!['Easy', 'Medium', 'Hard'].includes(p.difficulty)) errors.push(`Bad difficulty for ${p.id}`);
    if (!p.patterns.length) errors.push(`No patterns for ${p.id}`);
  }
  for (const t of TOPICS) {
    const n = CATALOG.filter((p) => p.topic === t).length;
    if (n !== TOPIC_QUOTA[t]) errors.push(`Topic "${t}" has ${n}, expected ${TOPIC_QUOTA[t]}`);
  }
  return errors;
}

if (process.argv[1]?.endsWith('validate-catalog.ts')) {
  const errors = validateCatalog();
  const unverified = CATALOG.filter((p) => p.metadata === 'unverified').length;
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  console.log(`Catalog OK: ${CATALOG.length} unique problems; ${unverified} flagged unverified.`);
  for (const t of TOPICS) console.log(`  ${String(CATALOG.filter((p) => p.topic === t).length).padStart(3)}  ${t}`);
}
