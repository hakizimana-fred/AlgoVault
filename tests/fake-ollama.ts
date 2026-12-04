import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A stand-in for Ollama that speaks its real HTTP protocol (JSON endpoints and newline-delimited streaming) on a loopback port.
 * No real model is involved: replies come from the `reply` callback, so tests exercise AlgoVault's client, streaming, cancellation
 * and error handling, not model quality.
 */
export interface FakeOllama {
  endpoint: string; requests: { path: string; body: any }[]; aborted: number; models: string[];
  reply: (body: any) => string | string[];
  chatDelayMs: number; failChatWith?: { status: number; error: string }; midStreamError?: string; stop: () => Promise<void>;
}

export async function startFakeOllama(models = ['qwen2.5-coder:7b']): Promise<FakeOllama> {
  const fake = { requests: [], aborted: 0, models, reply: () => 'OK', chatDelayMs: 0 } as unknown as FakeOllama;
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c as Buffer));
    req.on('end', async () => {
      const raw = Buffer.concat(chunks).toString('utf8'); const body = raw ? JSON.parse(raw) : {};
      const path = req.url ?? ''; fake.requests.push({ path, body });
      const json = (status: number, o: unknown) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (path === '/api/version') return json(200, { version: '0.9.9-fake' });
      if (path === '/api/tags') return json(200, { models: fake.models.map((name) => ({ name, model: name, size: 4_700_000_000, modified_at: '2026-01-01T00:00:00Z', details: { family: 'qwen2', parameter_size: '7.6B', quantization_level: 'Q4_K_M' } })) });
      if (path === '/api/show') return fake.models.includes(body.model) ? json(200, { details: { family: 'qwen2', parameter_size: '7.6B', quantization_level: 'Q4_K_M' }, model_info: { 'qwen2.context_length': 32768 }, capabilities: ['completion'] }) : json(404, { error: `model '${body.model}' not found` });
      if (path === '/api/ps') return json(200, { models: fake.models.slice(0, 1).map((name) => ({ name })) });
      if (path === '/api/generate') return json(200, { done: true });
      if (path === '/api/pull') {
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        for (const [completed, total] of [[0, 100], [50, 100], [100, 100]]) res.write(JSON.stringify({ status: 'pulling abc', completed, total }) + '\n');
        res.end(JSON.stringify({ status: 'success' }) + '\n'); return;
      }
      if (path === '/api/chat') {
        if (fake.failChatWith) return json(fake.failChatWith.status, { error: fake.failChatWith.error });
        if (!fake.models.includes(body.model)) return json(404, { error: `model '${body.model}' not found` });
        const out = fake.reply(body); const parts = Array.isArray(out) ? out : out.match(/[\s\S]{1,7}/g) ?? [''];
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        res.on('close', () => { if (!res.writableEnded) fake.aborted++; });
        for (const p of parts) {
          if (res.destroyed) return;
          res.write(JSON.stringify({ model: body.model, message: { role: 'assistant', content: p }, done: false }) + '\n');
          if (fake.chatDelayMs) await new Promise((r) => setTimeout(r, fake.chatDelayMs));
        }
        if (fake.midStreamError) { res.end(JSON.stringify({ error: fake.midStreamError }) + '\n'); return; }
        res.end(JSON.stringify({ model: body.model, message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', total_duration: 2_000_000_000, load_duration: 500_000_000, prompt_eval_count: 321, eval_count: 42 }) + '\n'); return;
      }
      json(404, { error: 'not found' });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  fake.endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  fake.stop = () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); });
  return fake;
}
