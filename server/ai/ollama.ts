import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import type { ModelDetails, ModelInfo } from '../../shared/ai.ts';
import { AiError, ThinkFilter, registerProvider, type AiProvider, type ChatChunk, type ChatRequest, type PullProgress, type RuntimeProbe } from './provider.ts';

const asObj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

function url(endpoint: string, path: string): string { return new URL(path, endpoint.endsWith('/') ? endpoint : endpoint + '/').toString(); }
function within(ms: number, signal?: AbortSignal): AbortSignal { return signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms); }

async function request(endpoint: string, path: string, init: RequestInit & { signal: AbortSignal }): Promise<Response> {
  let res: Response;
  try { res = await fetch(url(endpoint, path), init); } catch (e) {
    if (init.signal.aborted && (init.signal.reason as Error | undefined)?.name !== 'TimeoutError') throw new AiError('cancelled', 'Cancelled.');
    throw new AiError('runtime-down', `Cannot reach Ollama at ${endpoint}. Is it running? (${(e as Error).cause ? String(((e as Error).cause as Error).message ?? e) : (e as Error).message})`);
  }
  if (res.ok) return res;
  let msg = `HTTP ${res.status}`;
  try { const j = asObj(await res.json()); if (typeof j.error === 'string') msg = j.error; } catch { /* keep status text */ }
  if (res.status === 404 || /not found/i.test(msg)) throw new AiError('model-missing', `${msg}. Pick an installed model in AI settings, or download it with Ollama first.`);
  throw new AiError('model-failed', `Ollama reported: ${msg}`);
}

/** Reads newline-delimited JSON objects from a response body. */
async function* ndjson(res: Response, signal: AbortSignal): AsyncGenerator<Record<string, unknown>> {
  if (!res.body) throw new AiError('bad-response', 'Ollama returned an empty response.');
  const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
  const onAbort = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    for (;;) {
      let r: ReadableStreamReadResult<Uint8Array>;
      try { r = await reader.read(); } catch (e) { if (signal.aborted) throw new AiError('cancelled', 'Cancelled.'); throw new AiError('runtime-down', `The connection to Ollama was lost: ${(e as Error).message}`); }
      if (r.done) break;
      buf += dec.decode(r.value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line) continue;
        let j: unknown; try { j = JSON.parse(line); } catch { throw new AiError('bad-response', 'Ollama sent a line that is not valid JSON.'); }
        yield asObj(j);
      }
    }
    if (signal.aborted) throw new AiError('cancelled', 'Cancelled.');
    const rest = (buf + dec.decode()).trim();
    if (rest) { try { yield asObj(JSON.parse(rest)); } catch { throw new AiError('bad-response', 'Ollama sent a truncated reply.'); } }
  } finally { signal.removeEventListener('abort', onAbort); }
}

export function findExecutable(name: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', ''] : [''];
  const dirs = [...(env.PATH ?? '').split(delimiter), '/usr/local/bin', '/usr/bin', '/opt/homebrew/bin', '/snap/bin'].filter(Boolean);
  return dirs.some((d) => exts.some((x) => existsSync(join(d, name + x))));
}

export const ollama: AiProvider = {
  id: 'ollama', label: 'Ollama',
  setupSteps: () => [
    'Install Ollama from https://ollama.com/download (one-time, needs internet). On Linux: curl -fsSL https://ollama.com/install.sh | sh',
    'Start it if it is not already running: ollama serve (the desktop installers start it for you).',
    'Download a model once, for example: ollama pull qwen2.5-coder:7b. Models are several GB; AlgoVault never downloads one without you asking.',
    'After the download, everything works with no internet connection.',
  ],
  // The user-level install (~/.local/share/algovault/ollama) is not on PATH, so look there too.
  installed: () => findExecutable('ollama') || existsSync(join(homedir(), '.local/share/algovault/ollama/runtime/bin/ollama')),

  async probe(endpoint, signal): Promise<RuntimeProbe> {
    try {
      const res = await request(endpoint, 'api/version', { signal: within(2500, signal) });
      const v = asObj(await res.json().catch(() => ({}))).version;
      return { reachable: true, version: typeof v === 'string' ? v : undefined };
    } catch (e) { return { reachable: false, error: (e as Error).message }; }
  },

  async listModels(endpoint, signal): Promise<ModelInfo[]> {
    const res = await request(endpoint, 'api/tags', { signal: within(8000, signal) });
    const list = asObj(await res.json()).models;
    if (!Array.isArray(list)) return [];
    return list.map((m) => { const o = asObj(m); const d = asObj(o.details); return { name: String(o.name ?? o.model ?? ''), sizeBytes: num(o.size) ?? 0, family: typeof d.family === 'string' ? d.family : undefined, parameterSize: typeof d.parameter_size === 'string' ? d.parameter_size : undefined, quantization: typeof d.quantization_level === 'string' ? d.quantization_level : undefined, modifiedAt: typeof o.modified_at === 'string' ? o.modified_at : undefined }; }).filter((m) => m.name);
  },

  async showModel(endpoint, name, signal): Promise<ModelDetails> {
    const res = await request(endpoint, 'api/show', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: name }), signal: within(8000, signal) });
    const j = asObj(await res.json()); const d = asObj(j.details); const info = asObj(j.model_info);
    const ctxKey = Object.keys(info).find((k) => k.endsWith('.context_length'));
    return { name, contextLength: ctxKey ? num(info[ctxKey]) : undefined, family: typeof d.family === 'string' ? d.family : undefined, parameterSize: typeof d.parameter_size === 'string' ? d.parameter_size : undefined, quantization: typeof d.quantization_level === 'string' ? d.quantization_level : undefined, capabilities: Array.isArray(j.capabilities) ? j.capabilities.map(String) : undefined };
  },

  async loadedModels(endpoint, signal): Promise<string[]> {
    try { const res = await request(endpoint, 'api/ps', { signal: within(4000, signal) }); const l = asObj(await res.json()).models; return Array.isArray(l) ? l.map((m) => String(asObj(m).name ?? asObj(m).model ?? '')).filter(Boolean) : []; } catch { return []; }
  },

  async load(endpoint, name, signal): Promise<void> {
    // An empty generate request loads the model into memory without producing output.
    await request(endpoint, 'api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: name, keep_alive: '10m' }), signal: within(180_000, signal) });
  },

  async *chat(endpoint, req: ChatRequest): AsyncGenerator<ChatChunk> {
    const body: Record<string, unknown> = { model: req.model, messages: req.messages, stream: true, options: { temperature: req.temperature, num_predict: req.maxTokens, num_ctx: req.contextWindow } };
    if (req.format) body.format = req.format;
    const res = await request(endpoint, 'api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: req.signal });
    const filter = new ThinkFilter(); let finished = false;
    for await (const j of ndjson(res, req.signal)) {
      if (typeof j.error === 'string') throw new AiError(/not found/i.test(j.error) ? 'model-missing' : 'model-failed', `Ollama reported: ${j.error}`);
      const content = asObj(j.message).content;
      if (typeof content === 'string' && content) { const t = filter.push(content); if (t) yield { type: 'delta', text: t }; }
      if (j.done === true) {
        const tail = filter.flush(); if (tail) yield { type: 'delta', text: tail };
        finished = true;
        yield { type: 'done', stats: { promptTokens: num(j.prompt_eval_count), outputTokens: num(j.eval_count), totalMs: num(j.total_duration) === undefined ? undefined : Math.round(num(j.total_duration)! / 1e6), loadMs: num(j.load_duration) === undefined ? undefined : Math.round(num(j.load_duration)! / 1e6), doneReason: typeof j.done_reason === 'string' ? j.done_reason : undefined } };
      }
    }
    if (!finished) throw new AiError('bad-response', 'The model stopped before finishing its reply (connection closed).');
  },

  async *pull(endpoint, name, signal): AsyncGenerator<PullProgress> {
    const res = await request(endpoint, 'api/pull', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: name, stream: true }), signal });
    for await (const j of ndjson(res, signal)) {
      if (typeof j.error === 'string') throw new AiError('model-failed', `Ollama reported: ${j.error}`);
      yield { status: String(j.status ?? ''), completed: num(j.completed), total: num(j.total) };
    }
  },
};
registerProvider(ollama);
