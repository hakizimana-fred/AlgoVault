// HTTP surface of the AI Mentor (all under /api/ai). The browser never talks to the model runtime: this service does, and only on loopback.
import { LANGUAGES } from '../../shared/types.ts';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { decideHint, HINT_LEVELS, type Scope } from '../../shared/ai.ts';
import { normalizeBigO } from '../../shared/complexity.ts';
import { getContent } from '../core/catalog.ts';
import * as pg from '../core/progress.ts';
import { HttpError } from '../core/progress.ts';
import { getSettings } from '../core/settings.ts';
import { runTests } from '../exec/run.ts';
import { analyzeComplexity } from './static-complexity.ts';
import { CHALLENGE_KINDS, type ChallengeKind } from './prompts.ts';
import * as ch from './challenge-gen.ts';
import { hintFacts } from './context.ts';
import * as conv from './conversations.ts';
import { getHintState, setApproach, setStrictPaused } from './hints.ts';
import { AiHttpError, prepareTurn, type TurnRequest } from './mentor.ts';
import './ollama.ts';
import { AiError, getProvider } from './provider.ts';
import { computeStatus } from './status.ts';

export interface AiCtx {
  db: DatabaseSync; req: IncomingMessage; res: ServerResponse; path: string; method: string; url: URL;
  body: (limit: number) => Promise<Record<string, unknown>>;
  send: (status: number, body: unknown, headers?: Record<string, string>) => void;
  run: <T>(fn: () => Promise<T>) => Promise<T>;
}

const asInt = (v: unknown): number => { const n = Number(v); if (!Number.isInteger(n)) throw new HttpError(400, 'Bad id'); return n; };
const MODEL_RE = /^[\w.\-:/]{1,120}$/;

/** Aborts when the browser goes away (tab closed, Cancel pressed). */
function disconnectSignal(res: ServerResponse): AbortSignal { const ac = new AbortController(); res.on('close', () => { if (!res.writableEnded) ac.abort(); }); return ac.signal; }
function startStream(res: ServerResponse): (o: unknown) => void {
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  return (o) => { if (!res.destroyed) res.write(JSON.stringify(o) + '\n'); };
}
const aiErr = (e: AiError) => ({ error: e.message, code: e.code });

export async function handleAi(c: AiCtx): Promise<boolean> {
  const { db, path, method: m, res, url, send } = c; let g: RegExpExecArray | null;
  if (!path.startsWith('/api/ai/')) return false;
  try {
    return await route();
  } catch (e) {
    if (e instanceof AiHttpError) { send(e.status, { error: e.message, code: e.code }); return true; }
    if (e instanceof AiError) { send(e.code === 'cancelled' ? 499 : 409, aiErr(e)); return true; }
    throw e;
  }

  async function route(): Promise<boolean> {
    const s = getSettings(db).ai;
    if (path === '/api/ai/status' && m === 'GET') { send(200, await computeStatus(s)); return true; }

    if (path === '/api/ai/test' && m === 'POST') {
      const status = await computeStatus(s);
      if (status.phase !== 'ready') { send(200, { ok: false, phase: status.phase, message: status.message }); return true; }
      const t0 = Date.now(); let reply = ''; let tokens: number | undefined; let loadMs: number | undefined;
      try {
        for await (const ch of getProvider(s.provider).chat(s.endpoint, { model: s.model, messages: [{ role: 'user', content: 'Reply with the single word OK.' }], temperature: 0, maxTokens: 16, contextWindow: Math.min(s.contextWindow, 2048), signal: AbortSignal.any([disconnectSignal(res), AbortSignal.timeout(180_000)]) })) {
          if (ch.type === 'delta') reply += ch.text; else { tokens = ch.stats.outputTokens; loadMs = ch.stats.loadMs; }
        }
      } catch (e) { send(200, { ok: false, phase: status.phase, message: (e as Error).message }); return true; }
      send(200, { ok: true, phase: 'ready', message: 'The model answered.', reply: reply.trim().slice(0, 80), ms: Date.now() - t0, loadMs, tokens }); return true;
    }
    if (path === '/api/ai/models/load' && m === 'POST') {
      const b = await c.body(2000); const model = String(b.model ?? s.model);
      if (!MODEL_RE.test(model)) throw new HttpError(400, 'Bad model name');
      const t0 = Date.now(); await getProvider(s.provider).load(s.endpoint, model); send(200, { ok: true, ms: Date.now() - t0 }); return true;
    }
    if (path === '/api/ai/models/pull' && m === 'POST') {
      const b = await c.body(2000); const model = String(b.model ?? '');
      if (!MODEL_RE.test(model)) throw new HttpError(400, 'Bad model name');
      if (b.confirm !== true) throw new AiHttpError(409, 'confirm-needed', 'Downloading a model must be confirmed. It is several gigabytes and needs internet access.');
      const provider = getProvider(s.provider); if (!provider.pull) throw new HttpError(400, 'This provider cannot download models from AlgoVault.');
      const write = startStream(res);
      try { for await (const p of provider.pull(s.endpoint, model, disconnectSignal(res))) write({ t: 'progress', ...p }); write({ t: 'done' }); }
      catch (e) { if (!(e instanceof AiError && e.code === 'cancelled')) write({ t: 'error', ...(e instanceof AiError ? aiErr(e) : { error: (e as Error).message }) }); }
      res.end(); return true;
    }

    if (path === '/api/ai/chat' && m === 'POST') {
      const b = await c.body(600_000) as unknown as TurnRequest;
      const turn = await prepareTurn({ db, run: c.run }, b);
      const write = startStream(res);
      for await (const ev of turn.stream(disconnectSignal(res))) write(ev);
      res.end(); return true;
    }

    if (path === '/api/ai/conversations' && m === 'GET') {
      const pid = url.searchParams.get('problemId'); const scope = url.searchParams.get('scope') as Scope | null;
      send(200, conv.listConversations(db, { problemId: pid === null ? undefined : asInt(pid), scope: scope ?? undefined })); return true;
    }
    if (path === '/api/ai/conversations/current' && m === 'GET') {
      const scope = (url.searchParams.get('scope') ?? 'problem') as Scope; if (!['problem', 'concept', 'complexity'].includes(scope)) throw new HttpError(400, 'bad scope');
      const pid = scope === 'problem' ? asInt(url.searchParams.get('problemId')) : null;
      if (pid !== null && !pg.getProblemRow(db, pid)) throw new HttpError(404, 'Unknown problem');
      const cv = conv.currentConversation(db, scope, pid, url.searchParams.get('topic') ?? ''); send(200, { conversation: cv, messages: conv.messages(db, cv.id) }); return true;
    }
    if (path === '/api/ai/conversations' && m === 'POST') {
      const b = await c.body(2000); const scope = String(b.scope ?? 'problem') as Scope; const pid = scope === 'problem' ? asInt(b.problemId) : null;
      const cv = conv.createConversation(db, scope, pid, String(b.topic ?? '')); send(200, { conversation: cv, messages: [] }); return true;
    }
    if (path === '/api/ai/conversations' && m === 'DELETE') {
      const pid = url.searchParams.get('problemId'); send(200, { deleted: conv.deleteAll(db, pid === null ? {} : { problemId: asInt(pid) }) }); return true;
    }
    if ((g = /^\/api\/ai\/conversations\/(\d+)$/.exec(path))) {
      const id = asInt(g[1]); const cv = conv.getConversation(db, id); if (!cv) throw new HttpError(404, 'No such conversation');
      if (m === 'GET') { send(200, { conversation: cv, messages: conv.messages(db, id) }); return true; }
      if (m === 'DELETE') { conv.deleteConversation(db, id); send(200, { ok: true }); return true; }
    }
    if ((g = /^\/api\/ai\/conversations\/(\d+)\/clear$/.exec(path)) && m === 'POST') { conv.clearConversation(db, asInt(g[1])); send(200, { ok: true }); return true; }
    if ((g = /^\/api\/ai\/conversations\/(\d+)\/export$/.exec(path)) && m === 'GET') {
      const id = asInt(g[1]);
      if (url.searchParams.get('format') === 'json') { send(200, JSON.stringify({ conversation: conv.getConversation(db, id), messages: conv.messages(db, id) }), { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="mentor-conversation-${id}.json"` }); return true; }
      send(200, conv.exportMarkdown(db, id), { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': `attachment; filename="mentor-conversation-${id}.md"` }); return true;
    }

    if ((g = /^\/api\/ai\/hints\/(\d+)\/status$/.exec(path)) && m === 'POST') {
      const id = asInt(g[1]); if (!pg.getProblemRow(db, id)) throw new HttpError(404, 'Unknown problem');
      const b = await c.body(400_000); const st = getHintState(db, id); const facts = hintFacts(db, id, String(b.code ?? ''));
      send(200, { state: st, strictSetting: s.strictMode, strictActive: s.strictMode && !st.strictPaused, facts, levels: HINT_LEVELS.map((l) => ({ ...l, decision: decideHint(l.level, st, facts, s.strictMode) })) }); return true;
    }
    if ((g = /^\/api\/ai\/hints\/(\d+)$/.exec(path)) && m === 'PUT') {
      const id = asInt(g[1]); if (!pg.getProblemRow(db, id)) throw new HttpError(404, 'Unknown problem'); const b = await c.body(5000);
      if (typeof b.approach === 'string') setApproach(db, id, b.approach);
      if (typeof b.strictPaused === 'boolean') setStrictPaused(db, id, b.strictPaused);
      send(200, getHintState(db, id)); return true;
    }

    if (path === '/api/ai/complexity/analyze' && m === 'POST') {
      const b = await c.body(300_000); const code = String(b.code ?? ''); if (code.length > 100_000) throw new HttpError(413, 'Source code too large');
      if (b.language === 'python') throw new HttpError(409, 'The structural complexity analysis reads TypeScript/JavaScript only. Work the Python code out by hand, or ask the mentor.');
      send(200, analyzeComplexity(code)); return true;
    }
    if (path === '/api/ai/complexity/claim' && m === 'POST') {
      const b = await c.body(300_000); const code = String(b.code ?? ''); const t = String(b.timeClaim ?? '').slice(0, 60), sp = String(b.spaceClaim ?? '').slice(0, 60);
      if (code.length > 100_000) throw new HttpError(413, 'Source code too large'); if (!t.trim() && !sp.trim()) throw new HttpError(400, 'State a time and/or space complexity first.');
      if (b.language === 'python') throw new HttpError(409, 'The structural complexity check reads TypeScript/JavaScript only.');
      const st = analyzeComplexity(code);
      const judge = (claim: string, est: string) => (!claim.trim() ? 'unchecked' : normalizeBigO(claim) === normalizeBigO(est) ? 'consistent' : 'disagrees') as 'consistent' | 'disagrees' | 'unchecked';
      const time = judge(t, st.time), space = judge(sp, st.space);
      const verdict = [time, space].includes('disagrees') ? 'disagrees' : [time, space].includes('consistent') ? 'consistent' : 'unchecked';
      const pid = b.problemId === undefined || b.problemId === null ? null : asInt(b.problemId);
      db.prepare('INSERT INTO ai_claims(problem_id, time_claim, space_claim, static_time, static_space, confidence, verdict, created_at) VALUES(?,?,?,?,?,?,?,?)').run(pid, t, sp, st.time, st.space, st.confidence, verdict, new Date().toISOString());
      send(200, { analysis: st, time, space, verdict, note: 'The analysis is a heuristic over your code’s structure. A match is encouraging; a mismatch is a prompt to count operations by hand, not a verdict.' }); return true;
    }
    if (path === '/api/ai/verify-alternative' && m === 'POST') {
      const b = await c.body(300_000); const id = asInt(b.problemId); const content = getContent(id); if (!content) throw new HttpError(409, 'No local tests for this problem.');
      const code = String(b.code ?? ''); if (code.length > 100_000) throw new HttpError(413, 'Source code too large');
      const lang = LANGUAGES.find((l) => l === b.language) ?? 'typescript';
      const r = await c.run(() => runTests({ language: lang, code, spec: content.spec, tests: content.tests, limits: getSettings(db).limits, typeCheck: false }));
      send(200, { status: r.status, passed: r.passed, total: r.total, message: r.message ?? null, note: 'Run once by the local test runner; nothing was saved or recorded.' }); return true;
    }

    if (path === '/api/ai/dp-draft' && m === 'GET') {
      const key = String(url.searchParams.get('key') ?? ''); if (!/^[\w:-]{1,40}$/.test(key)) throw new HttpError(400, 'bad key');
      const r = db.prepare('SELECT data_json FROM ai_dp_drafts WHERE problem_key = ?').get(key) as { data_json: string } | undefined; send(200, r ? JSON.parse(r.data_json) : {}); return true;
    }
    if (path === '/api/ai/dp-draft' && m === 'PUT') {
      const b = await c.body(20_000); const key = String(b.key ?? ''); if (!/^[\w:-]{1,40}$/.test(key)) throw new HttpError(400, 'bad key');
      db.prepare('INSERT INTO ai_dp_drafts(problem_key, data_json, updated_at) VALUES(?,?,?) ON CONFLICT(problem_key) DO UPDATE SET data_json=excluded.data_json, updated_at=excluded.updated_at').run(key, JSON.stringify(b.fields ?? {}), new Date().toISOString()); send(200, { ok: true }); return true;
    }

    if (path === '/api/ai/challenges' && m === 'GET') { send(200, ch.listChallenges(db)); return true; }
    if (path === '/api/ai/challenges/generate' && m === 'POST') {
      const b = await c.body(20_000); const kind = String(b.kind ?? 'similar') as ChallengeKind; if (!CHALLENGE_KINDS.includes(kind)) throw new HttpError(400, 'Unknown challenge kind');
      const pid = b.problemId === undefined || b.problemId === null ? undefined : asInt(b.problemId); let context = '';
      if (pid !== undefined) { const row = pg.getProblemRow(db, pid); if (!row) throw new HttpError(404, 'Unknown problem'); context = `${row.title} (${row.difficulty}, ${row.topic}; tags: ${row.patterns.join(', ')}). ${getContent(pid)?.summary ?? ''}`; }
      const out = await ch.generateChallenge(db, c.run, { kind, sourceProblemId: pid, focus: String(b.focus ?? '').slice(0, 200), context }, disconnectSignal(res));
      send(200, 'failed' in out ? { ...out } : { ...out, challenge: ch.challengeView(db, out.id) }); return true;
    }
    if ((g = /^\/api\/ai\/challenges\/(\d+)$/.exec(path)) && m === 'GET') { send(200, ch.challengeView(db, asInt(g[1]))); return true; }
    if ((g = /^\/api\/ai\/challenges\/(\d+)\/run$/.exec(path)) && m === 'POST') {
      const b = await c.body(300_000); send(200, await ch.runChallenge(db, c.run, asInt(g[1]), String(b.code ?? ''), LANGUAGES.find((l) => l === b.language) ?? 'typescript')); return true;
    }
    if ((g = /^\/api\/ai\/challenges\/(\d+)\/reveal$/.exec(path)) && m === 'POST') { send(200, ch.revealNext(db, asInt(g[1]))); return true; }
    throw new HttpError(404, 'Not found');
  }
}
