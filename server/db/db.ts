import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync, copyFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { MIGRATIONS } from './migrations.ts';

export function dataDir(): string {
  if (process.env.ALGOVAULT_DATA_DIR) return process.env.ALGOVAULT_DATA_DIR;
  const base = process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share');
  return join(base, 'algovault');
}
export const backupDir = (): string => join(dataDir(), 'backups');

export interface OpenResult { db: DatabaseSync; recovered?: string; migratedFrom?: number; path: string }

function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function listBackups(): { name: string; path: string; bytes: number; mtime: string }[] {
  const dir = backupDir();
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.db')).map((name) => {
    const path = join(dir, name); const st = statSync(path);
    return { name, path, bytes: st.size, mtime: st.mtime.toISOString() };
  }).sort((a, b) => b.name.localeCompare(a.name));
}

/** Consistent online snapshot (works while the app is running, WAL-safe). */
export function createBackup(db: DatabaseSync, label = 'auto'): string {
  mkdirSync(backupDir(), { recursive: true });
  let path = join(backupDir(), `algovault-${stamp()}-${label}.db`);
  for (let i = 1; existsSync(path); i++) path = join(backupDir(), `algovault-${stamp()}-${label}-${i}.db`);
  db.exec(`VACUUM INTO '${path.replace(/'/g, "''")}'`);
  return path;
}

export function pruneBackups(keep: number): void {
  const all = listBackups();
  for (const b of all.slice(Math.max(1, keep))) { try { unlinkSync(b.path); } catch { /* ignore */ } }
}

function integrityOk(db: DatabaseSync): boolean {
  try { return (db.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check === 'ok'; } catch { return false; }
}

function configure(db: DatabaseSync): void {
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
}

export function migrate(db: DatabaseSync): number | undefined {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
  const cur = (db.prepare('SELECT COALESCE(MAX(version),0) AS v FROM schema_migrations').get() as { v: number }).v;
  const pending = MIGRATIONS.filter((m) => m.version > cur);
  for (const m of pending) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations(version, applied_at) VALUES (?, ?)').run(m.version, new Date().toISOString());
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw new Error(`Migration ${m.version} failed: ${(e as Error).message}`); }
  }
  return pending.length ? cur : undefined;
}

export function openDatabase(file = join(dataDir(), 'algovault.db')): OpenResult {
  mkdirSync(dataDir(), { recursive: true });
  let recovered: string | undefined;
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file);
    configure(db);
    if (!integrityOk(db)) throw new Error('integrity_check failed');
  } catch (e) {
    // Corrupted database (e.g. power loss on a bad disk): keep the broken file aside, restore the newest good backup.
    try { db?.close(); } catch { /* ignore */ }
    if (existsSync(file)) copyFileSync(file, `${file}.corrupt-${stamp()}`);
    for (const ext of ['', '-wal', '-shm']) try { unlinkSync(file + ext); } catch { /* ignore */ }
    const good = listBackups().find((b) => { try { const t = new DatabaseSync(b.path, { readOnly: true }); const ok = integrityOk(t); t.close(); return ok; } catch { return false; } });
    if (good) { copyFileSync(good.path, file); recovered = `Database was damaged (${(e as Error).message}); restored from backup ${good.name}. Work since that backup may be lost.`; }
    else recovered = `Database was damaged (${(e as Error).message}); no valid backup was available, so a fresh database was created. The damaged file was kept next to it.`;
    db = new DatabaseSync(file);
    configure(db);
  }
  // A backup before applying migrations to a non-empty database lets us roll back by hand.
  const hasData = (db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='schema_migrations'").get() as { n: number }).n > 0;
  const latest = MIGRATIONS[MIGRATIONS.length - 1]!.version;
  if (hasData) {
    const cur = (db.prepare('SELECT COALESCE(MAX(version),0) AS v FROM schema_migrations').get() as { v: number }).v;
    if (cur < latest) createBackup(db, `pre-migration-v${cur}`);
  }
  const migratedFrom = migrate(db);
  return { db, recovered, migratedFrom, path: file };
}
