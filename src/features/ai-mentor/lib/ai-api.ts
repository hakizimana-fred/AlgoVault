import type { AiStatus, ChatMessage, Conversation, HintLevelInfo, HintDecision, HintState, ExplainLevel, MentorMode, MessageMeta, Scope } from '../../../../shared/ai.ts';
import { ApiError, call } from '../../../lib/api.ts';

export interface TurnBody {
  scope: Scope; problemId?: number; conversationId?: number; mode: MentorMode; message: string; hintLevel?: number; confirmSolution?: boolean;
  code?: string; language?: string; approach?: string; explain?: ExplainLevel; topic?: string; includeTrace?: boolean; dpLab?: string; noHistory?: boolean;
}
export type StreamEvent =
  | { t: 'start'; conversation: Conversation; userMessage: ChatMessage; context: NonNullable<MessageMeta['context']> }
  | { t: 'delta'; text: string }
  | { t: 'done'; message: ChatMessage; hint?: HintState }
  | { t: 'error'; code: string; message: string };
export interface HintStatus { state: HintState; strictSetting: boolean; strictActive: boolean; facts: { attempts: number; codeChanged: boolean }; levels: (HintLevelInfo & { decision: HintDecision })[] }
export interface ChallengeView {
  id: number; kind: string; model: string; title: string; statement: string; fn: string; params: { name: string; type: string }[]; returns: string; constraints: { maxLength: number; minValue: number; maxValue: number; notes: string[] };
  difficulty: string; skills: string[]; examples: { input: unknown[]; expected: unknown }[]; testCount: number; hints: string[]; hintsTotal: number; explanation: string | null; expectedComplexity: string | null;
  reveal: number; solvedAt: string | null; draft: string; checks: { check: string; passed: boolean; detail: string }[]; attempts: { status: string; passed: number; total: number; created_at: string }[]; validationNote: string;
}

/** Fetches the NDJSON chat stream. Pre-stream refusals (hint locked, runtime down …) arrive as normal JSON errors with a `code`. */
export async function streamChat(body: TurnBody, onEvent: (e: StreamEvent) => void, signal: AbortSignal): Promise<void> {
  let res: Response;
  try { res = await fetch('/api/ai/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AlgoVault': '1' }, body: JSON.stringify(body), signal }); }
  catch (e) { if (signal.aborted) return; throw new ApiError(0, 'Cannot reach the local AlgoVault service.'); }
  if (!res.ok) { const j = (await res.json().catch(() => ({}))) as { error?: string; code?: string }; const err = new ApiError(res.status, j.error ?? `HTTP ${res.status}`) as ApiError & { code?: string }; err.code = j.code; throw err; }
  const reader = res.body!.getReader(); const dec = new TextDecoder(); let buf = '';
  try {
    for (;;) {
      const r = await reader.read(); if (r.done) break; buf += dec.decode(r.value, { stream: true });
      let nl: number; while ((nl = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1); if (line) onEvent(JSON.parse(line) as StreamEvent); }
    }
  } catch (e) { if (!signal.aborted) throw e; }
}

export async function streamPull(model: string, onProgress: (p: { status: string; completed?: number; total?: number }) => void, signal: AbortSignal): Promise<void> {
  const res = await fetch('/api/ai/models/pull', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AlgoVault': '1' }, body: JSON.stringify({ model, confirm: true }), signal });
  if (!res.ok) throw new ApiError(res.status, ((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`);
  const reader = res.body!.getReader(); const dec = new TextDecoder(); let buf = '';
  for (;;) {
    const r = await reader.read(); if (r.done) break; buf += dec.decode(r.value, { stream: true });
    let nl: number; while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1); if (!line) continue;
      const ev = JSON.parse(line) as { t: string; status?: string; completed?: number; total?: number; error?: string };
      if (ev.t === 'error') throw new ApiError(500, ev.error ?? 'Download failed'); if (ev.t === 'progress') onProgress({ status: ev.status ?? '', completed: ev.completed, total: ev.total });
    }
  }
}

export const ai = {
  status: () => call<AiStatus>('GET', '/api/ai/status'),
  test: () => call<{ ok: boolean; phase: string; message: string; reply?: string; ms?: number; loadMs?: number; tokens?: number }>('POST', '/api/ai/test', {}),
  load: (model: string) => call<{ ok: boolean; ms: number }>('POST', '/api/ai/models/load', { model }),
  current: (scope: Scope, problemId?: number, topic = '') => call<{ conversation: Conversation; messages: ChatMessage[] }>('GET', `/api/ai/conversations/current?scope=${scope}${problemId !== undefined ? `&problemId=${problemId}` : ''}&topic=${encodeURIComponent(topic)}`),
  conversation: (id: number) => call<{ conversation: Conversation; messages: ChatMessage[] }>('GET', `/api/ai/conversations/${id}`),
  conversations: (problemId?: number) => call<Conversation[]>('GET', `/api/ai/conversations${problemId !== undefined ? `?problemId=${problemId}` : ''}`),
  newConversation: (scope: Scope, problemId?: number, topic = '') => call<{ conversation: Conversation; messages: ChatMessage[] }>('POST', '/api/ai/conversations', { scope, problemId, topic }),
  clear: (id: number) => call<unknown>('POST', `/api/ai/conversations/${id}/clear`, {}),
  remove: (id: number) => call<unknown>('DELETE', `/api/ai/conversations/${id}`),
  removeAll: (problemId?: number) => call<{ deleted: number }>('DELETE', `/api/ai/conversations${problemId !== undefined ? `?problemId=${problemId}` : ''}`),
  hintStatus: (problemId: number, code: string) => call<HintStatus>('POST', `/api/ai/hints/${problemId}/status`, { code }),
  hintPut: (problemId: number, b: { approach?: string; strictPaused?: boolean }) => call<HintState>('PUT', `/api/ai/hints/${problemId}`, b),
  claim: (b: { problemId?: number; code: string; timeClaim: string; spaceClaim: string }) => call<{ analysis: { time: string; space: string; confidence: string; reasons: string[]; assumptions: string[] }; time: string; space: string; verdict: string; note: string }>('POST', '/api/ai/complexity/claim', b),
  verifyAlternative: (b: { problemId: number; code: string; language: string }) => call<{ status: string; passed: number; total: number; message: string | null; note: string }>('POST', '/api/ai/verify-alternative', b),
  dpDraftGet: (key: string) => call<Record<string, string>>('GET', `/api/ai/dp-draft?key=${encodeURIComponent(key)}`),
  dpDraftPut: (key: string, fields: Record<string, string>) => call<unknown>('PUT', '/api/ai/dp-draft', { key, fields }),
  challenges: () => call<{ id: number; title: string; kind: string; difficulty: string; solved: boolean; createdAt: string }[]>('GET', '/api/ai/challenges'),
  generate: (b: { kind: string; problemId?: number; focus?: string }, signal?: AbortSignal) => call<{ failed?: boolean; reasons?: string[]; attempts: number; challenge?: ChallengeView; checks?: ChallengeView['checks'] }>('POST', '/api/ai/challenges/generate', b, { signal }),
  challenge: (id: number) => call<ChallengeView>('GET', `/api/ai/challenges/${id}`),
  challengeRun: (id: number, code: string, language: string) => call<import('../../../../shared/types.ts').RunResult>('POST', `/api/ai/challenges/${id}/run`, { code, language }),
  challengeReveal: (id: number) => call<ChallengeView>('POST', `/api/ai/challenges/${id}/reveal`, {}),
};
