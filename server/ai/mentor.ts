// One mentor turn: gate -> persist the question -> build context -> stream from the local model -> validate -> persist.
// Everything that can refuse the learner happens in prepareTurn(), before any streaming starts, so refusals are plain JSON errors.
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { decideHint, EXPLAIN_LEVELS, levelInfo, MENTOR_MODES, type ChatMessage, type Conversation, type ExplainLevel, type MentorMode, type MessageMeta, type Scope, type VisualPlan } from '../../shared/ai.ts';
import type { Snap } from '../../shared/trace.ts';
import { LANGUAGES } from '../../shared/types.ts';
import { validatePlan } from '../../shared/visual-plan.ts';
import { getContent } from '../core/catalog.ts';
import * as pg from '../core/progress.ts';
import { HttpError } from '../core/progress.ts';
import { getSettings } from '../core/settings.ts';
import { traceTest } from '../trace/run.ts';
import { buildContext, gatherProblemContext, hintFacts, approxTokens, type BuiltContext, type ContextInput } from './context.ts';
import * as conv from './conversations.ts';
import { getHintState, recordHintDelivered, setApproach } from './hints.ts';
import './ollama.ts';
import { AiError, getProvider, type ChatTurn } from './provider.ts';
import { VISUAL_SCHEMA, systemPrompt } from './prompts.ts';
import { modelContextLength } from './status.ts';
import { analyzeComplexity } from './static-complexity.ts';
import { parseJsonObject, validateResponse } from './validate.ts';
import { DP_PROBLEMS } from '../../shared/dp.ts';
import { buildLearningSummary } from '../learn/analytics.ts';

export class AiHttpError extends HttpError {
  code: string;
  constructor(status: number, code: string, message: string) { super(status, message); this.code = code; }
}

export interface TurnRequest {
  scope: Scope; problemId?: number; conversationId?: number; mode: MentorMode; message: string; hintLevel?: number; confirmSolution?: boolean;
  code?: string; language?: string; approach?: string; explain?: ExplainLevel; topic?: string; includeTrace?: boolean; dpLab?: string; noHistory?: boolean; extraContext?: { name: string; body: string }[];
}
export interface Deps { db: DatabaseSync; run: <T>(fn: () => Promise<T>) => Promise<T> }
export type MentorEvent =
  | { t: 'start'; conversation: Conversation; userMessage: ChatMessage; context: NonNullable<MessageMeta['context']> }
  | { t: 'delta'; text: string }
  | { t: 'done'; message: ChatMessage; hint?: ReturnType<typeof getHintState> }
  | { t: 'error'; code: string; message: string };

export interface Turn { conversation: Conversation; userMessage: ChatMessage; stream(signal: AbortSignal): AsyncGenerator<MentorEvent> }

const CONCEPT_SKILLS: [RegExp, string[]][] = [
  [/binary search/i, ['binary search boundaries']], [/two pointer|sliding|hash/i, ['pointer manipulation', 'hash-map operations']], [/recurs|backtrack/i, ['recursion']],
  [/dynamic|dp\b|memo/i, ['dynamic programming']], [/graph|bfs|dfs/i, ['graph traversal']], [/tree|heap|trie/i, ['tree traversal']], [/complexity|big-?o/i, ['complexity analysis']],
];

function snap(v: Snap, depth = 0): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.slice(0, 8).map((x) => snap(x, depth + 1)).join(',')}${v.length > 8 ? ',…' : ''}]`;
  const o = v as { $: string; entries?: [Snap, Snap][]; items?: Snap[]; f?: Record<string, Snap>; name?: string };
  if (o.$ === 'Map') return `Map{${(o.entries ?? []).slice(0, 6).map(([k, x]) => `${snap(k, depth + 1)}:${snap(x, depth + 1)}`).join(',')}}`;
  if (o.$ === 'Set') return `Set{${(o.items ?? []).slice(0, 6).map((x) => snap(x, depth + 1)).join(',')}}`;
  if (o.$ === 'obj') return depth > 1 ? '{…}' : `{${Object.entries(o.f ?? {}).slice(0, 5).map(([k, x]) => `${k}:${snap(x, depth + 1)}`).join(',')}}`;
  return o.$ === 'fn' ? 'fn' : o.$;
}
/** Compact text form of a trace: the first few and last several steps (where a bug usually shows). */
export function summarizeTrace(events: { k: string; line: number; vars?: Record<string, Snap>; value?: Snap; name?: string }[]): string {
  const fmt = (e: (typeof events)[number]) => `L${e.line} ${e.k}${e.name ? ' ' + e.name : ''}${e.k === 'ret' ? ' → ' + snap(e.value ?? null) : ''} ${Object.entries(e.vars ?? {}).slice(0, 6).map(([k, v]) => `${k}=${snap(v)}`).join(' ')}`.trim();
  const pick = events.length <= 22 ? events : [...events.slice(0, 5), ...events.slice(-16)];
  return `Execution trace of the first failing test (${events.length} steps${events.length > 22 ? '; first 5 and last 16 shown' : ''}):\n${pick.map(fmt).join('\n')}`;
}

export async function prepareTurn(d: Deps, req: TurnRequest): Promise<Turn> {
  const { db } = d;
  const settings = getSettings(db); const ai = settings.ai;
  if (!ai.enabled) throw new AiHttpError(409, 'disabled', 'The AI Mentor is switched off in settings.');
  if (!(MENTOR_MODES as readonly string[]).includes(req.mode)) throw new AiHttpError(400, 'bad-request', 'Unknown mentor mode.');
  const message = String(req.message ?? '').trim();
  if (message.length > 4000) throw new AiHttpError(413, 'bad-request', 'Message is too long (4000 characters).');
  const scope = req.scope;
  if (!['problem', 'concept', 'complexity'].includes(scope)) throw new AiHttpError(400, 'bad-request', 'Unknown scope.');
  if (scope === 'problem' && !pg.getProblemRow(db, Number(req.problemId))) throw new AiHttpError(404, 'bad-request', 'Unknown problem.');
  const problemId = scope === 'problem' ? Number(req.problemId) : null;
  if (['hint', 'socratic', 'debug', 'review'].includes(req.mode) && scope !== 'problem') throw new AiHttpError(400, 'bad-request', `${req.mode} mode needs a problem.`);
  if (req.mode !== 'hint' && !message && req.mode !== 'review' && req.mode !== 'visual') throw new AiHttpError(400, 'bad-request', 'Write a question first.');
  const code = String(req.code ?? '').slice(0, 200_000);
  const language = LANGUAGES.find((l) => l === req.language) ?? 'typescript';
  const explain = EXPLAIN_LEVELS.includes(req.explain as ExplainLevel) ? req.explain : undefined;
  const strict = ai.strictMode && !(problemId !== null && getHintState(db, problemId).strictPaused);

  // ---- local runtime and model must really be there
  if (!ai.model) throw new AiHttpError(409, 'no-model', 'No model is selected. Open AI settings and choose an installed model.');
  const provider = getProvider(ai.provider);
  let models;
  try { models = await provider.listModels(ai.endpoint); } catch (e) { throw new AiHttpError(409, 'runtime-down', (e as Error).message); }
  if (!models.some((m) => m.name === ai.model)) throw new AiHttpError(409, 'model-missing', `The model "${ai.model}" is not installed. Pick an installed model in AI settings.`);

  // ---- gates (deterministic, before anything is generated)
  let hintLevel: number | undefined;
  if (req.mode === 'hint') {
    hintLevel = Number(req.hintLevel);
    const facts = hintFacts(db, problemId!, code); const st = getHintState(db, problemId!);
    if (req.approach !== undefined) st.approach = setApproach(db, problemId!, String(req.approach)).approach;
    const dec = decideHint(hintLevel, st, facts, ai.strictMode);
    if (!dec.ok) throw new AiHttpError(409, 'hint-locked', `${dec.reason} ${dec.next}`);
    if (dec.needsConfirm && req.confirmSolution !== true) throw new AiHttpError(409, 'confirm-needed', `Level ${hintLevel} (${levelInfo(hintLevel).name}) goes beyond hints into the solution. Confirm if you want it.`);
  } else if (req.approach !== undefined && problemId !== null) setApproach(db, problemId, String(req.approach));
  if (strict && problemId !== null && (req.mode === 'debug' || req.mode === 'review')) {
    const f = hintFacts(db, problemId, code);
    if (!f.codeChanged || f.attempts < 1) throw new AiHttpError(409, 'strict-needs-attempt', 'Strict Learning Mode: write an attempt and press Run once first, so there is something concrete to debug or review. Hints (levels 1-2) and Socratic questions are open now, and you can pause strict mode for this problem.');
  }

  // ---- conversation + persist the question first (so it survives a failed generation)
  let c = req.conversationId ? conv.getConversation(db, req.conversationId) : conv.currentConversation(db, scope, problemId, scope === 'problem' ? '' : String(req.topic ?? '').slice(0, 80));
  if (!c) throw new AiHttpError(404, 'bad-request', 'Unknown conversation.');
  const prior = conv.messages(db, c.id);
  const userText = message || (req.mode === 'hint' ? `Hint level ${hintLevel}: ${levelInfo(hintLevel!).name}.` : req.mode === 'review' ? 'Please review my code.' : 'Show me.');
  const lastMsg = prior[prior.length - 1];
  const userMessage = lastMsg && lastMsg.role === 'user' && lastMsg.content === userText && lastMsg.mode === req.mode ? lastMsg : conv.addMessage(db, c.id, 'user', req.mode, userText, { hintLevel, explain, topic: req.topic });
  // Earlier replies were written for the code as it was then. Say so, so a small model does not echo an analysis of a solution the learner has since changed.
  const codeHash = createHash('sha1').update(code.trim()).digest('hex').slice(0, 12);
  const prevReply = [...prior].reverse().find((m) => m.role === 'assistant' && m.meta.codeHash);
  const codeChanged = !!prevReply && prevReply.meta.codeHash !== codeHash;
  const OLD = '[Written for an OLDER version of the learner\'s code, which has since changed. Do not reuse this analysis.]\n';
  const history = req.noHistory ? [] : (lastMsg === userMessage ? prior.slice(0, -1) : prior).filter((m) => m.content.trim())
    .map((m) => ({ role: m.role, content: m.role === 'assistant' && m.meta.codeHash && m.meta.codeHash !== codeHash ? OLD + m.content : m.content }));
  c = conv.getConversation(db, c.id)!;

  // ---- context
  const ctxLen = Math.min(ai.contextWindow, (await modelContextLength(ai, ai.model)) ?? Infinity);
  const promptChars = Math.max(4000, Math.round((ctxLen - ai.maxTokens - 200) * 3.5));
  const sys = systemPrompt({ mode: req.mode, hintLevel, strict, explain, language });
  const ctxBudget = Math.min(24_000, Math.max(2500, Math.round(promptChars * 0.6) - sys.length - userText.length));

  let input: ContextInput; let analysis: ReturnType<typeof analyzeComplexity> | undefined;
  if (problemId !== null) {
    let trace: string | undefined;
    input = gatherProblemContext(db, { problemId, mode: req.mode, hintLevel, strict, code, language, approach: getHintState(db, problemId).approach || undefined });
    const fail = input.workspace?.run?.failures[0]; const content = getContent(problemId);
    if (req.includeTrace && language !== 'python' && fail && content && input.workspace?.run?.sameCode) {
      const t = content.tests[fail.index];
      if (t) { const r = await d.run(() => traceTest({ code, spec: content.spec, test: t, limits: settings.limits })); if (r.ok && r.events.length) trace = summarizeTrace(r.events as never); }
      input.workspace!.trace = trace;
    }
    // the structural analysis reads TypeScript syntax, so it is skipped for Python rather than guessing from the wrong grammar
    if (['complexity', 'review', 'dp', 'ask', 'debug'].includes(req.mode) && code.trim() && language !== 'python') analysis = analyzeComplexity(code);
  } else {
    const topic = String(req.topic ?? '').slice(0, 80);
    const wanted = new Set(CONCEPT_SKILLS.filter(([re]) => re.test(topic + ' ' + message)).flatMap(([, s]) => s));
    const skills = buildLearningSummary(db).skills.filter((s) => wanted.has(s.skill)).map((s) => `${s.skill}: ${s.state}, ${s.confidence} confidence, ${s.evidenceCount} evidence`);
    input = { mode: req.mode, strict, learner: skills.length ? { skills, attempts: 'not tied to a problem', mistakes: [], hints: 'n/a', misconceptions: [], ownNotes: '' } : undefined, learning: { objective: topic ? `Understand: ${topic}` : 'Understand the concept asked about', curriculum: [] }, extra: [...(topic ? [{ name: 'topic', body: topic }] : []), ...(req.extraContext ?? [])] };
    if (code.trim()) { input.workspace = { language, code, starterUnchanged: false, run: null }; if (language !== 'python') analysis = analyzeComplexity(code); }
  }
  if (codeChanged && !req.noHistory) (input.extra ??= []).push({ name: 'code-changed', body: 'The learner changed their code since your previous reply. Analyse the code in the code section as it is NOW. Do not repeat your earlier reply; mention what changed if it matters.' });
  if (req.dpLab) {
    const lab = DP_PROBLEMS.map((f) => f()).find((x) => x.id === req.dpLab);
    if (lab) (input.extra ??= []).push({ name: 'dp-lab-reference', body: `Practice problem: ${lab.title}. ${lab.statement} (${lab.instance})\nReference derivation (for YOU to check the learner against; do not reveal a field until the learner has attempted it):\n- state: ${lab.identify.state}\n- transition: ${lab.identify.transition}\n- base: ${lab.identify.base}\n- order: ${lab.identify.order}\n- answer: ${lab.identify.answer}` });
  }
  const built: BuiltContext = buildContext(input, ctxBudget);
  const system = `${sys}\n\n${built.text}`;
  const histBudget = Math.max(1500, promptChars - system.length - userText.length);
  const fit = conv.fitHistory(history, histBudget);
  const turns: ChatTurn[] = [{ role: 'system', content: system }, ...fit.kept, { role: 'user', content: userText }];
  const contextMeta = { sections: built.sections, approxTokens: approxTokens(system.length + fit.kept.reduce((n, m) => n + m.content.length, 0) + userText.length), stale: built.stale, ground: built.ground };
  const convo = c;

  async function* stream(signal: AbortSignal): AsyncGenerator<MentorEvent> {
    yield { t: 'start', conversation: convo, userMessage, context: contextMeta };
    let text = '';
    const meta: MessageMeta = { model: ai.model, codeHash, hintLevel, context: contextMeta, explain, topic: req.topic };
    const save = (content: string, extra: Partial<MessageMeta> = {}) => conv.addMessage(db, convo.id, 'assistant', req.mode, content, { ...meta, ...extra });
    try {
      for await (const chunk of provider.chat(ai.endpoint, { model: ai.model, messages: turns, temperature: ai.temperature, maxTokens: ai.maxTokens, contextWindow: ctxLen, format: req.mode === 'visual' ? VISUAL_SCHEMA : undefined, signal })) {
        if (chunk.type === 'delta') { text += chunk.text; if (req.mode !== 'visual') yield { t: 'delta', text: chunk.text }; }
        else {
          meta.promptTokens = chunk.stats.promptTokens; meta.outputTokens = chunk.stats.outputTokens; meta.totalMs = chunk.stats.totalMs;
          if (chunk.stats.doneReason === 'length') meta.warnings = [{ kind: 'truncated', message: 'The reply hit the maximum output length and may be cut off. Raise "maximum output tokens" in AI settings.' }];
        }
      }
    } catch (e) {
      const err = e instanceof AiError ? e : new AiError('model-failed', (e as Error).message);
      if (text.trim() && req.mode !== 'visual') save(text, { partial: true, error: err.message });
      if (err.code !== 'cancelled') yield { t: 'error', code: err.code, message: err.message };
      return;
    }
    if (req.mode === 'visual') {
      let content: string; const extra: Partial<MessageMeta> = {};
      try {
        const v = validatePlan(parseJsonObject(text), { testCount: problemId !== null ? getContent(problemId)?.tests.length ?? 0 : 0 });
        if (!v.ok) throw new Error(v.error);
        extra.plan = v.plan as VisualPlan; content = v.plan.narration.join('\n\n') || 'Here is the visualization.';
      } catch (e) {
        content = `I could not produce a valid visualization plan (${(e as Error).message}). Try rephrasing, for example name the structure and the operations.`;
        extra.warnings = [{ kind: 'empty', message: 'The model’s plan was rejected by validation, so nothing was drawn.' }];
      }
      const message = save(content, extra); yield { t: 'done', message }; return;
    }
    const v = validateResponse(text, { mode: req.mode, hintLevel, strict, confirmedPass: built.confirmedPass, analysis });
    const warnings = [...(meta.warnings ?? []), ...v.warnings];
    const message = save(v.text || '(no reply)', { warnings, alternative: v.alternative, complexity: v.complexity });
    let hint: ReturnType<typeof getHintState> | undefined;
    if (req.mode === 'hint' && v.text) hint = recordHintDelivered(db, problemId!, hintLevel!);
    yield { t: 'done', message, hint };
  }
  return { conversation: c, userMessage, stream };
}
