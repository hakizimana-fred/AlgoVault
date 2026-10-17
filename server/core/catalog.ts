import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import { CATALOG } from '../../catalog/problems.ts';
import type { ProblemContent } from '../../shared/types.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const CONTENT_FILE = join(HERE, '..', '..', 'catalog', 'generated', 'content.json');

let content: Record<string, ProblemContent> | undefined;
export function loadContent(): Record<string, ProblemContent> {
  if (!content) content = existsSync(CONTENT_FILE) ? (JSON.parse(readFileSync(CONTENT_FILE, 'utf8')) as Record<string, ProblemContent>) : {};
  return content;
}
export function getContent(id: number): ProblemContent | undefined { return loadContent()[String(id)]; }

/** Keep the problems table in sync with the bundled manifest (idempotent). */
export function seedCatalog(db: DatabaseSync): void {
  const up = db.prepare(`INSERT INTO problems(id,title,slug,url,difficulty,topic,patterns,metadata,premium,position)
    VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title, slug=excluded.slug, url=excluded.url,
    difficulty=excluded.difficulty, topic=excluded.topic, patterns=excluded.patterns, metadata=excluded.metadata, premium=excluded.premium, position=excluded.position`);
  db.exec('BEGIN');
  try {
    CATALOG.forEach((p, i) => up.run(p.id, p.title, p.slug, p.url, p.difficulty, p.topic, JSON.stringify(p.patterns), p.metadata, p.premium ? 1 : 0, i));
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
