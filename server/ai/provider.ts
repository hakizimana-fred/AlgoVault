// Provider abstraction for local inference runtimes. Ollama is the first implementation; LM Studio or a llama.cpp server
// would implement the same interface without touching the mentor, hint, context or validation code.
import type { ModelDetails, ModelInfo } from '../../shared/ai.ts';

export interface ChatTurn { role: 'system' | 'user' | 'assistant'; content: string }
export interface ChatRequest {
  model: string; messages: ChatTurn[]; temperature: number; maxTokens: number; contextWindow: number;
  /** 'json' or a JSON schema object: ask the runtime for structured output (always re-validated by the caller) */
  format?: 'json' | Record<string, unknown>; signal: AbortSignal;
}
export interface ChatStats { promptTokens?: number; outputTokens?: number; totalMs?: number; loadMs?: number; doneReason?: string }
export type ChatChunk = { type: 'delta'; text: string } | { type: 'done'; stats: ChatStats };
export interface PullProgress { status: string; completed?: number; total?: number }

export interface RuntimeProbe { reachable: boolean; version?: string; error?: string }

/** Raised for failures the learner can act on (runtime down, model missing, out of memory …). `code` is stable for the UI. */
export class AiError extends Error {
  code: 'runtime-down' | 'model-missing' | 'model-failed' | 'bad-response' | 'cancelled' | 'disabled' | 'no-model';
  constructor(code: AiError['code'], message: string) { super(message); this.code = code; }
}

export interface AiProvider {
  id: string; label: string;
  /** Plain-language setup steps shown when the runtime is not there. */
  setupSteps(): string[];
  /** True when a runtime executable appears to be installed (best effort; undefined when it cannot be known). */
  installed(): boolean | undefined;
  probe(endpoint: string, signal?: AbortSignal): Promise<RuntimeProbe>;
  listModels(endpoint: string, signal?: AbortSignal): Promise<ModelInfo[]>;
  showModel(endpoint: string, name: string, signal?: AbortSignal): Promise<ModelDetails>;
  /** Names of models currently held in memory by the runtime. */
  loadedModels(endpoint: string, signal?: AbortSignal): Promise<string[]>;
  load(endpoint: string, name: string, signal?: AbortSignal): Promise<void>;
  chat(endpoint: string, req: ChatRequest): AsyncGenerator<ChatChunk>;
  /** Download a model. Only ever called after an explicit learner action. */
  pull?(endpoint: string, name: string, signal: AbortSignal): AsyncGenerator<PullProgress>;
}

const registry = new Map<string, AiProvider>();
export const registerProvider = (p: AiProvider): void => { registry.set(p.id, p); };
export function getProvider(id: string): AiProvider {
  const p = registry.get(id);
  if (!p) throw new AiError('disabled', `Unknown AI provider "${id}".`);
  return p;
}
export const listProviders = (): { id: string; label: string }[] => [...registry.values()].map((p) => ({ id: p.id, label: p.label }));

/** Removes <think>…</think> reasoning blocks from a stream, even when a tag is split across chunks. */
export class ThinkFilter {
  private buf = ''; private inside = false;
  push(chunk: string): string {
    this.buf += chunk; let out = '';
    for (;;) {
      if (this.inside) {
        const end = this.buf.indexOf('</think>');
        if (end < 0) { this.buf = this.buf.slice(Math.max(0, this.buf.length - 8)); return out; }
        this.buf = this.buf.slice(end + 8).replace(/^\s+/, ''); this.inside = false;
      } else {
        const start = this.buf.indexOf('<think>');
        if (start >= 0) { out += this.buf.slice(0, start); this.buf = this.buf.slice(start + 7); this.inside = true; continue; }
        // keep a possible partial opening tag at the end
        let keep = 0; for (let k = Math.min(6, this.buf.length); k > 0; k--) if ('<think>'.startsWith(this.buf.slice(-k))) { keep = k; break; }
        out += this.buf.slice(0, this.buf.length - keep); this.buf = this.buf.slice(this.buf.length - keep); return out;
      }
    }
  }
  flush(): string { const r = this.inside ? '' : this.buf; this.buf = ''; return r; }
}
