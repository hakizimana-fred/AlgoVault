import type { DatabaseSync } from 'node:sqlite';
import { CATALOG } from '../../catalog/problems.ts';
import { createBackup, pruneBackups } from '../db/db.ts';
import { getSettings } from './settings.ts';
import { HttpError } from './progress.ts';

/** Tables holding user data (the problem catalog is re-seeded from the app bundle). */
export const USER_TABLES = ['problem_state', 'drafts', 'submissions', 'notes', 'reviews', 'review_log', 'statements', 'settings', 'coach_progress', 'submission_findings', 'learn_events', 'complexity_runs', 'complexity_answers', 'diagnostic_attempts', 'pattern_attempts', 'dp_attempts', 'explanations', 'challenge_attempts', 'challenge_state', 'challenge_drafts', 'trials', 'ai_conversations', 'ai_messages', 'ai_hint_state', 'ai_hint_log', 'ai_challenges', 'ai_challenge_attempts', 'ai_dp_drafts', 'ai_claims'] as const;
const FORMAT = 'algovault-export';

export interface ExportFile { format: typeof FORMAT; version: 1; exportedAt: string; schemaVersion: number; tables: Record<string, Record<string, unknown>[]> }

export function exportAll(db: DatabaseSync): ExportFile {
  const schemaVersion = (db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as { v: number }).v;
  const tables: ExportFile['tables'] = {};
  for (const t of USER_TABLES) tables[t] = db.prepare(`SELECT * FROM ${t}`).all() as Record<string, unknown>[];
  return { format: FORMAT, version: 1, exportedAt: new Date().toISOString(), schemaVersion, tables };
}

function columns(db: DatabaseSync, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
}

export function validateExport(data: unknown): ExportFile {
  const d = data as Partial<ExportFile> | null;
  if (!d || d.format !== FORMAT || d.version !== 1 || typeof d.tables !== 'object' || d.tables === null) throw new HttpError(400, 'Not an AlgoVault export file.');
  for (const t of USER_TABLES) if (d.tables[t] !== undefined && !Array.isArray(d.tables[t])) throw new HttpError(400, `Export file table "${t}" is malformed.`);
  const known = new Set(CATALOG.map((p) => p.id));
  for (const row of [...(d.tables.submissions ?? []), ...(d.tables.drafts ?? []), ...(d.tables.notes ?? []), ...(d.tables.reviews ?? []), ...(d.tables.statements ?? [])]) {
    if (!known.has(Number((row as Record<string, unknown>).problem_id))) throw new HttpError(400, `Export references unknown problem ${String((row as Record<string, unknown>).problem_id)}.`);
  }
  return d as ExportFile;
}

/** Replaces all user data with the export's contents, atomically. A safety backup is taken first. */
export function restoreAll(db: DatabaseSync, data: unknown): { safetyBackup: string; rows: number } {
  const file = validateExport(data);
  const safetyBackup = createBackup(db, 'pre-restore');
  let rows = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const t of USER_TABLES) db.exec(`DELETE FROM ${t}`);
    db.exec("DELETE FROM sqlite_sequence WHERE name IN ('submissions','review_log','learn_events','complexity_runs','complexity_answers','diagnostic_attempts','pattern_attempts','dp_attempts','explanations','challenge_attempts','trials','ai_conversations','ai_messages','ai_hint_log','ai_challenges','ai_challenge_attempts','ai_claims')");
    for (const t of USER_TABLES) {
      const allowed = new Set(columns(db, t));
      for (const row of file.tables[t] ?? []) {
        const keys = Object.keys(row).filter((k) => allowed.has(k));
        if (!keys.length) continue;
        db.prepare(`INSERT INTO ${t}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`).run(...keys.map((k) => row[k] as never));
        rows++;
      }
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw new HttpError(400, `Restore failed and was rolled back: ${(e as Error).message}`);
  }
  return { safetyBackup, rows };
}

/** All accepted (else latest) solutions as one Markdown document, grouped by topic. */
export function exportSolutionsMarkdown(db: DatabaseSync): string {
  const rows = db.prepare(`
    SELECT s.problem_id, s.language, s.code, s.status, s.created_at FROM submissions s
    WHERE s.kind='submit' AND s.id = (
      SELECT s2.id FROM submissions s2 WHERE s2.problem_id = s.problem_id AND s2.kind='submit'
      ORDER BY (s2.status='ACCEPTED') DESC, s2.id DESC LIMIT 1)`).all() as { problem_id: number; language: string; code: string; status: string; created_at: string }[];
  const byId = new Map(rows.map((r) => [r.problem_id, r]));
  let out = `# AlgoVault solutions\n\nExported ${new Date().toISOString()}\n`;
  let topic = '';
  for (const p of CATALOG) {
    const r = byId.get(p.id);
    if (!r) continue;
    if (p.topic !== topic) { topic = p.topic; out += `\n## ${topic}\n`; }
    out += `\n### ${p.id}. ${p.title} (${p.difficulty}) — ${r.status}\n${p.url}\n\n\`\`\`${r.language === 'typescript' ? 'ts' : r.language === 'python' ? 'python' : 'js'}\n${r.code.trimEnd()}\n\`\`\`\n`;
  }
  return out;
}

export function autoBackupIfDue(db: DatabaseSync): string | undefined {
  const s = getSettings(db);
  const last = db.prepare("SELECT value FROM settings WHERE key = 'lastAutoBackup'").get() as { value: string } | undefined;
  const lastMs = last ? Date.parse(JSON.parse(last.value) as string) : 0;
  if (Date.now() - lastMs < s.backupIntervalHours * 3600_000) return undefined;
  const hasWork = (db.prepare('SELECT (SELECT COUNT(*) FROM submissions) + (SELECT COUNT(*) FROM drafts) AS n').get() as { n: number }).n > 0;
  if (!hasWork) return undefined;
  const path = createBackup(db, 'auto');
  db.prepare("INSERT INTO settings(key,value) VALUES('lastAutoBackup', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(new Date().toISOString()));
  pruneBackups(s.backupKeep);
  return path;
}
