import type { DatabaseSync } from 'node:sqlite';
import type { Language, RunResult } from '../../shared/types.ts';
import { HttpError } from '../core/progress.ts';
import { TEMPLATES, buildSuite, clampParams, pickMutant, runChallenge, specOf, statementOf, templateById, type ChallengeParams, type MutantResult, type Template } from './challenges.ts';
import { diagnose } from './detective.ts';

export type Mode = 'solve' | 'mutation';
export interface Req { template: string; seed: number; params: ChallengeParams; mode: Mode }

export function parseReq(b: Record<string, unknown>): Req {
  let t: Template; try { t = templateById(String(b.template)); } catch { throw new HttpError(400, 'Unknown template'); }
  const seed = Math.floor(Number(b.seed)); if (!Number.isFinite(seed) || seed < 1 || seed > 2_147_483_647) throw new HttpError(400, 'seed must be an integer between 1 and 2147483647');
  const mode = b.mode === 'mutation' ? 'mutation' : 'solve';
  return { template: t.id, seed, params: clampParams((b.params ?? {}) as Record<string, unknown>), mode };
}
export const keyOf = (r: Req): string => `${r.template}:${r.seed}:${r.mode}:${Buffer.from(JSON.stringify(r.params)).toString('base64url')}`;

const mutants = new Map<string, MutantResult | null>();
async function mutantFor(r: Req, t: Template): Promise<MutantResult> {
  const k = keyOf(r); let m = mutants.get(k);
  if (m === undefined) { m = await pickMutant(t, buildSuite(t, r.seed, r.params), r.seed); mutants.set(k, m); if (mutants.size > 200) mutants.delete(mutants.keys().next().value as string); }
  if (!m) throw new HttpError(500, 'Could not construct a bug for this combination; try another seed.');
  return m;
}

export function templateMeta() {
  return TEMPLATES.map((t) => ({ id: t.id, title: t.title, difficulty: t.difficulty, skill: t.skill, uses: t.uses, properties: t.properties, signature: t.starter.split('\n')[0]!.replace(/ \{$/, '') }));
}

export async function generate(r: Req) {
  const t = templateById(r.template); const suite = buildSuite(t, r.seed, r.params);
  const base = {
    key: keyOf(r), label: 'Generated challenge — not a LeetCode problem', template: t.id, title: t.title, seed: r.seed, params: r.params, mode: r.mode, difficulty: t.difficulty,
    statement: statementOf(t, r.params), signature: t.starter.split('\n')[0]!.replace(/ \{$/, ''), properties: t.properties, totalTests: suite.tests.length,
    examples: suite.tests.slice(0, 3).map((x) => ({ name: x.name, input: x.input, expected: x.expected })),
  };
  if (r.mode === 'solve') return { ...base, code: t.starter };
  const m = await mutantFor(r, t);
  return { ...base, code: m.code, statement: `Find and fix the bug. The function below is meant to do this:\n\n${statementOf(t, r.params)}\n\nIt contains exactly one injected defect and currently fails ${m.failing} of ${m.total} tests.`, failing: m.failing };
}

export interface RunOut { result: RunResult; findings: ReturnType<typeof diagnose>; fixed: boolean; revealed?: { category: string; line: number; description: string } }

export async function run(db: DatabaseSync, r: Req, code: string, language: Language, limits?: { perTestMs: number }): Promise<RunOut> {
  const t = templateById(r.template); const suite = buildSuite(t, r.seed, r.params);
  const result = await runChallenge(t, suite, code, language, limits);
  const findings = diagnose({ code, spec: specOf(t), run: result });
  const key = keyOf(r);
  if (result.status !== 'INTERNAL_ERROR') { // infrastructure failures are not attempts
    db.prepare('INSERT INTO challenge_attempts(key, template, seed, mode, status, passed, total, created_at) VALUES(?,?,?,?,?,?,?,?)').run(key, r.template, r.seed, r.mode, result.status, result.passed, result.total, new Date().toISOString());
    if (result.status === 'ACCEPTED') db.prepare('INSERT INTO challenge_state(key, template, mode, reveal, solved_at) VALUES(?,?,?,0,?) ON CONFLICT(key) DO UPDATE SET solved_at = COALESCE(solved_at, excluded.solved_at)').run(key, r.template, r.mode, new Date().toISOString());
  }
  const out: RunOut = { result, findings, fixed: result.status === 'ACCEPTED' };
  if (out.fixed && r.mode === 'mutation') { const m = await mutantFor(r, t); out.revealed = { category: m.mutation.category, line: m.mutation.line, description: m.mutation.description }; }
  return out;
}

/** Hint ladder for bug-finding. Each level must be requested in order. */
export async function reveal(db: DatabaseSync, r: Req, level: number): Promise<{ level: number; text: string }> {
  if (r.mode !== 'mutation') throw new HttpError(400, 'Hints exist only for find-the-bug challenges');
  if (![1, 2, 3].includes(level)) throw new HttpError(400, 'level must be 1, 2 or 3');
  const key = keyOf(r); const row = db.prepare('SELECT reveal FROM challenge_state WHERE key = ?').get(key) as { reveal: number } | undefined; const cur = row?.reveal ?? 0;
  if (level > cur + 1) throw new HttpError(409, `Hints go one level at a time (currently ${cur}).`);
  const att = (db.prepare('SELECT COUNT(*) AS n FROM challenge_attempts WHERE key = ?').get(key) as { n: number }).n;
  if (att === 0) throw new HttpError(409, 'Run the code at least once and look at the failing tests before asking for a hint.');
  const t = templateById(r.template); const m = await mutantFor(r, t);
  if (level > cur) db.prepare('INSERT INTO challenge_state(key, template, mode, reveal) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET reveal = excluded.reveal').run(key, r.template, r.mode, level);
  const text = level === 1 ? `The defect is a “${m.mutation.category}” bug.` : level === 2 ? `Look at line ${m.mutation.line}.` : `In terms of the original correct code: ${m.mutation.description}.`;
  return { level, text };
}

const KEY_RE = /^[\w.:=-]{1,400}$/;
export function getDraft(db: DatabaseSync, key: string): { code: string | null } { if (!KEY_RE.test(key)) throw new HttpError(400, 'bad key'); const r = db.prepare('SELECT code FROM challenge_drafts WHERE key = ?').get(key) as { code: string } | undefined; return { code: r?.code ?? null }; }
export function putDraft(db: DatabaseSync, key: string, code: string): void {
  if (!KEY_RE.test(key)) throw new HttpError(400, 'bad key'); if (code.length > 100_000) throw new HttpError(413, 'Source code too large');
  db.prepare('INSERT INTO challenge_drafts(key, code, updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET code = excluded.code, updated_at = excluded.updated_at').run(key, code, new Date().toISOString());
}
