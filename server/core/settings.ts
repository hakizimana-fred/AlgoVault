import type { DatabaseSync } from 'node:sqlite';
import { DEFAULT_LIMITS, LANGUAGES, type Language, type Limits } from '../../shared/types.ts';
import { DEFAULT_AI, loopbackEndpoint, sanitizeAi, type AiSettings } from '../../shared/ai.ts';
import { HttpError } from './progress.ts';
import { DEFAULT_SCHEDULER, parseIntervals, type SchedulerConfig } from './scheduler.ts';

export interface Settings {
  theme: 'dark' | 'light';
  fontSize: number;
  tabSize: number;
  wordWrap: boolean;
  minimap: boolean;
  vimMode: boolean;
  defaultLanguage: Language;
  typeCheck: boolean;
  limits: Limits;
  reviewIntervals: string; // "1,3,7,14"
  backupIntervalHours: number;
  backupKeep: number;
  ai: AiSettings;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark', fontSize: 14, tabSize: 2, wordWrap: false, minimap: false, vimMode: true, defaultLanguage: 'typescript', typeCheck: true,
  limits: { ...DEFAULT_LIMITS }, reviewIntervals: DEFAULT_SCHEDULER.intervals.join(','), backupIntervalHours: 24, backupKeep: 14, ai: { ...DEFAULT_AI },
};

export function getSettings(db: DatabaseSync): Settings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const stored: Record<string, unknown> = {};
  for (const r of rows) { try { stored[r.key] = JSON.parse(r.value); } catch { /* ignore bad row */ } }
  return sanitize({ ...DEFAULT_SETTINGS, ...stored, limits: { ...DEFAULT_LIMITS, ...(stored.limits as object | undefined) }, ai: { ...DEFAULT_AI, ...(stored.ai as object | undefined) } });
}

const clamp = (n: unknown, lo: number, hi: number, d: number): number => (typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d);

export function sanitize(s: Settings): Settings {
  return {
    theme: s.theme === 'light' ? 'light' : 'dark',
    fontSize: clamp(s.fontSize, 10, 28, 14),
    tabSize: clamp(s.tabSize, 1, 8, 2),
    wordWrap: !!s.wordWrap, minimap: !!s.minimap, vimMode: !!s.vimMode,
    defaultLanguage: LANGUAGES.includes(s.defaultLanguage) ? s.defaultLanguage : 'typescript',
    typeCheck: s.typeCheck !== false,
    limits: {
      perTestMs: clamp(s.limits.perTestMs, 100, 30000, DEFAULT_LIMITS.perTestMs),
      totalMs: clamp(s.limits.totalMs, 500, 120000, DEFAULT_LIMITS.totalMs),
      memoryMb: clamp(s.limits.memoryMb, 32, 2048, DEFAULT_LIMITS.memoryMb),
      outputKb: clamp(s.limits.outputKb, 4, 1024, DEFAULT_LIMITS.outputKb),
    },
    reviewIntervals: parseIntervals(String(s.reviewIntervals)) ? parseIntervals(String(s.reviewIntervals))!.join(',') : DEFAULT_SCHEDULER.intervals.join(','),
    backupIntervalHours: clamp(s.backupIntervalHours, 1, 24 * 30, 24),
    backupKeep: clamp(s.backupKeep, 1, 200, 14),
    ai: sanitizeAi(s.ai),
  };
}

export function saveSettings(db: DatabaseSync, patch: Partial<Settings>): Settings {
  const cur = getSettings(db);
  if (patch.ai?.endpoint !== undefined && !loopbackEndpoint(String(patch.ai.endpoint))) throw new HttpError(400, 'The AI endpoint must be on this computer (localhost or 127.0.0.1). AlgoVault never sends your code to another machine.');
  const next = sanitize({ ...cur, ...patch, limits: { ...cur.limits, ...(patch.limits ?? {}) }, ai: { ...cur.ai, ...(patch.ai ?? {}) } });
  const up = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  db.exec('BEGIN');
  try { for (const [k, v] of Object.entries(next)) up.run(k, JSON.stringify(v)); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  return next;
}

export function schedulerConfig(s: Settings): SchedulerConfig {
  return { ...DEFAULT_SCHEDULER, intervals: parseIntervals(s.reviewIntervals) ?? DEFAULT_SCHEDULER.intervals };
}
