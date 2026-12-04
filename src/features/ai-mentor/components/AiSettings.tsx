import { useRef, useState } from 'react';
import type { AiSettings as S } from '../../../../shared/ai.ts';
import { api } from '../../../lib/api.ts';
import { useAiStatus } from '../hooks/use-mentor-chat.ts';
import { ai, streamPull } from '../lib/ai-api.ts';

const gb = (b: number) => `${(b / 2 ** 30).toFixed(1)} GB`;
const PHASE_COLOR: Record<string, string> = { ready: 'text-ok', disabled: 'text-muted' };

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="grid grid-cols-1 items-center gap-1 sm:grid-cols-[220px_1fr]"><span>{label}{hint && <span className="block text-[11px] text-muted">{hint}</span>}</span><span className="flex flex-wrap items-center gap-2">{children}</span></label>;
}

export function AiSettings() {
  const { status, error, refresh } = useAiStatus();
  const [msg, setMsg] = useState(''); const [endpoint, setEndpoint] = useState<string | null>(null);
  const [test, setTest] = useState<Awaited<ReturnType<typeof ai.test>> | null>(null); const [testing, setTesting] = useState(false);
  const [pull, setPull] = useState<{ model: string; status: string; pct: number | null } | null>(null); const [confirmPull, setConfirmPull] = useState<string | null>(null); const [customPull, setCustomPull] = useState('');
  const [loading, setLoading] = useState(''); const abort = useRef<AbortController | null>(null);

  const patch = async (p: Partial<S>) => { try { await api.saveSettings({ ai: p } as never); setMsg(''); await refresh(); } catch (e) { setMsg((e as Error).message); } };
  if (!status) return <p className="p-4 text-muted">{error ? `Cannot check the local AI runtime: ${error}` : 'Checking the local AI runtime…'}</p>;
  const s = status.settings; const sel = status.selected; const ctxMax = sel?.details?.contextLength;
  const runTest = async () => { setTesting(true); setTest(null); try { setTest(await ai.test()); } catch (e) { setTest({ ok: false, phase: status.phase, message: (e as Error).message }); } finally { setTesting(false); await refresh(); } };
  const doPull = async (model: string) => {
    setConfirmPull(null); const ac = new AbortController(); abort.current = ac; setPull({ model, status: 'starting', pct: null }); setMsg('');
    try { await streamPull(model, (p) => setPull({ model, status: p.status, pct: p.total ? Math.round(((p.completed ?? 0) / p.total) * 100) : null }), ac.signal); setMsg(`Downloaded ${model}.`); }
    catch (e) { if (!ac.signal.aborted) setMsg(`Download failed: ${(e as Error).message}`); else setMsg('Download cancelled. Ollama keeps partial data and resumes if you start it again.'); }
    finally { setPull(null); abort.current = null; await refresh(); }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <header><h1 className="text-base font-semibold">Local AI settings</h1><p className="text-muted">The mentor runs on a model on this computer. Nothing is sent to any cloud service, and AlgoVault works fully without it. Once a model is downloaded, the mentor works offline.</p></header>
      {msg && <p role="status" className="rounded border border-line p-2">{msg}</p>}

      <section className="space-y-2 rounded border border-line bg-panel p-3" aria-label="Runtime status">
        <h2 className="font-semibold">Status</h2>
        <p className={PHASE_COLOR[status.phase] ?? 'text-warn'} role="status"><strong>{status.phase === 'ready' ? '● Ready' : `○ ${status.phase.replaceAll('-', ' ')}`}</strong>: {status.message}</p>
        <p className="text-[12px] text-muted">Runtime: {status.runtime.state.replaceAll('-', ' ')}{status.runtime.version ? ` · Ollama ${status.runtime.version}` : ''} · {status.hardware.cpuThreads} CPU threads · {status.hardware.totalMemGb} GB RAM{status.hardware.gpu ? ` · GPU ${status.hardware.gpu.name} (${status.hardware.gpu.vramGb} GB)` : ' · no NVIDIA GPU detected'}</p>
        {status.runtime.error && <p className="mono text-[11px] text-muted">{status.runtime.error}</p>}
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={() => void refresh()}>Check again</button>
          <button className="btn" onClick={() => void runTest()} disabled={testing || status.phase !== 'ready'} title="Sends a one-word request to the model and times it">{testing ? 'Testing…' : 'Test connection'}</button>
        </div>
        {test && <p role="status" className={test.ok ? 'text-ok' : 'text-bad'}>{test.ok ? `The model answered "${test.reply}" in ${((test.ms ?? 0) / 1000).toFixed(1)} s${test.loadMs ? ` (loading took ${(test.loadMs / 1000).toFixed(1)} s)` : ''}.` : `Test failed: ${test.message}`}</p>}
        {['runtime-missing', 'runtime-stopped', 'runtime-unreachable', 'no-models'].includes(status.phase) && <div><h3 className="font-medium">Setup</h3><ol className="list-decimal space-y-0.5 pl-5 text-[12px]">{status.setup.map((x) => <li key={x}>{x}</li>)}</ol></div>}
      </section>

      <section className="space-y-2 rounded border border-line bg-panel p-3">
        <h2 className="font-semibold">Provider and endpoint</h2>
        <Row label="Enable the AI Mentor"><input type="checkbox" checked={s.enabled} onChange={(e) => void patch({ enabled: e.target.checked })} /></Row>
        <Row label="Provider" hint="LM Studio and llama.cpp can be added later through the same interface."><select className="input" value={s.provider} onChange={() => {}}><option value="ollama">Ollama</option></select></Row>
        <Row label="Endpoint" hint="Must be on this computer (localhost / 127.0.0.1)."><input className="input w-64" value={endpoint ?? s.endpoint} onChange={(e) => setEndpoint(e.target.value)} onBlur={() => { if (endpoint !== null && endpoint !== s.endpoint) void patch({ endpoint }).then(() => setEndpoint(null)); }} aria-label="Endpoint" /></Row>
      </section>

      <section className="space-y-2 rounded border border-line bg-panel p-3">
        <h2 className="font-semibold">Installed models</h2>
        {status.models.length === 0 ? <p className="text-muted">None found.</p> : (
          <table className="dt"><thead><tr><th>Use</th><th>Model</th><th>Size</th><th>Parameters</th><th>Memory</th><th /></tr></thead><tbody>
            {status.models.map((m) => (
              <tr key={m.name}><td><input type="radio" name="model" aria-label={`Use ${m.name}`} checked={s.model === m.name} onChange={() => void patch({ model: m.name })} /></td>
                <td className="mono">{m.name}</td><td>{gb(m.sizeBytes)}</td><td>{[m.parameterSize, m.quantization].filter(Boolean).join(' · ') || '—'}</td><td>{m.loaded ? <span className="text-ok">loaded</span> : <span className="text-muted">not loaded</span>}</td>
                <td><button className="btn !py-0" disabled={!!loading || m.loaded} onClick={async () => { setLoading(m.name); try { const r = await ai.load(m.name); setMsg(`Loaded ${m.name} in ${(r.ms / 1000).toFixed(1)} s.`); } catch (e) { setMsg((e as Error).message); } finally { setLoading(''); await refresh(); } }}>{loading === m.name ? 'Loading…' : 'Load now'}</button></td></tr>
            ))}</tbody></table>
        )}
        {sel && !sel.downloaded && <p className="text-warn" role="alert">“{sel.name}” is selected but not installed in Ollama. Choose an installed model, or download it below.</p>}
        {sel?.details && <p className="text-[12px] text-muted">Selected: {[sel.details.family, sel.details.parameterSize, sel.details.quantization].filter(Boolean).join(' · ')}{sel.details.contextLength ? ` · supports up to ${sel.details.contextLength.toLocaleString()} tokens of context` : ''}</p>}
      </section>

      <section className="space-y-2 rounded border border-line bg-panel p-3">
        <h2 className="font-semibold">Suggested models for this computer</h2>
        <p className="text-[12px] text-muted">Advisory only: based on {status.hardware.gpu ? 'GPU memory' : 'installed RAM'}. Real speed depends on the model, quantization, CPU/GPU and what else is running; try a smaller one if replies feel slow. Downloads come from the Ollama registry and need internet, once. Nothing is downloaded unless you press a button here.</p>
        <ul className="space-y-1">
          {status.recommendations.map((r) => (
            <li key={r.model} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1"><span className="mono">{r.model}</span><span className="flex-1 text-[12px] text-muted">{r.why} (≈{r.approxDownloadGb} GB)</span>
              {r.installed ? <span className="chip text-ok">installed</span> : confirmPull === r.model
                ? <span className="flex items-center gap-1"><span className="text-[11px] text-warn">≈{r.approxDownloadGb} GB from the internet. Continue?</span><button className="btn btn-primary !py-0" disabled={status.runtime.state !== 'running'} onClick={() => void doPull(r.model)}>Download</button><button className="btn !py-0" onClick={() => setConfirmPull(null)}>Cancel</button></span>
                : <button className="btn !py-0" disabled={!!pull || status.runtime.state !== 'running'} onClick={() => setConfirmPull(r.model)}>Download…</button>}</li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-2"><input className="input w-56" placeholder="another model, e.g. qwen3:14b" value={customPull} onChange={(e) => setCustomPull(e.target.value)} aria-label="Model name to download" />
          {confirmPull === customPull && customPull ? <><span className="text-[11px] text-warn">Size unknown until it starts; models are several GB. Continue?</span><button className="btn btn-primary !py-0" onClick={() => void doPull(customPull)}>Download</button></> : <button className="btn !py-0" disabled={!/^[\w.\-:/]{1,120}$/.test(customPull) || !!pull || status.runtime.state !== 'running'} onClick={() => setConfirmPull(customPull)}>Download…</button>}</div>
        {pull && <div role="status" className="space-y-1"><p>Downloading <span className="mono">{pull.model}</span>: {pull.status}{pull.pct !== null ? ` · ${pull.pct}%` : ''}</p>{pull.pct !== null && <progress className="w-full" max={100} value={pull.pct} />}<button className="btn" onClick={() => abort.current?.abort()}>Cancel download</button></div>}
      </section>

      <section className="space-y-2 rounded border border-line bg-panel p-3">
        <h2 className="font-semibold">Generation</h2>
        <Row label="Temperature" hint="Lower is steadier. 0.2 to 0.4 suits tutoring."><input className="input w-20" type="number" step={0.05} min={0} max={1.5} key={s.temperature} defaultValue={s.temperature} onBlur={(e) => void patch({ temperature: Number(e.target.value) })} /></Row>
        <Row label="Maximum output tokens" hint="Upper bound on one reply."><input className="input w-24" type="number" min={64} max={8192} step={64} key={s.maxTokens} defaultValue={s.maxTokens} onBlur={(e) => void patch({ maxTokens: Number(e.target.value) })} /></Row>
        <Row label="Context window (tokens)" hint={ctxMax ? `This model supports up to ${ctxMax.toLocaleString()}. Larger windows use more memory.` : 'Larger windows use more memory.'}><input className="input w-24" type="number" min={1024} step={1024} max={ctxMax ?? 131072} key={s.contextWindow} defaultValue={s.contextWindow} onBlur={(e) => void patch({ contextWindow: Number(e.target.value) })} /></Row>
      </section>

      <section className="space-y-2 rounded border border-line bg-panel p-3">
        <h2 className="font-semibold">Learning mode</h2>
        <Row label="Strict Learning Mode" hint="Hints rise one level at a time, you try or explain before advanced help, and full solutions stay hidden by default. You can pause it per problem."><input type="checkbox" checked={s.strictMode} onChange={(e) => void patch({ strictMode: e.target.checked })} /></Row>
        <div className="flex gap-2"><button className="btn" onClick={async () => { if (window.confirm('Delete ALL mentor conversations? Hint history and skill evidence are kept.')) { const r = await ai.removeAll(); setMsg(`Deleted ${r.deleted} conversation(s).`); } }}>Delete all mentor conversations</button></div>
        <p className="text-[11px] text-muted">Conversations are stored in your local database (question and answer text only; the code and notes sent as context are not stored). They are part of Export all data and backups.</p>
      </section>
    </div>
  );
}
