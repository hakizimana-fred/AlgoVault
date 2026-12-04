import type { AiSettings, AiStatus, ModelDetails, ModelInfo, Phase } from '../../shared/ai.ts';
import { detectHardware, recommend } from './hardware.ts';
import './ollama.ts';
import { AiError, getProvider } from './provider.ts';

const ctxCache = new Map<string, number | undefined>();
/** Context length a model supports, when the runtime says so (cached; failures are not cached). */
export async function modelContextLength(s: AiSettings, model: string): Promise<number | undefined> {
  const key = `${s.endpoint}|${model}`;
  if (ctxCache.has(key)) return ctxCache.get(key);
  try { const d = await getProvider(s.provider).showModel(s.endpoint, model); ctxCache.set(key, d.contextLength); return d.contextLength; } catch { return undefined; }
}

const MESSAGES: Record<Phase, string> = {
  disabled: 'The AI Mentor is switched off. AlgoVault works fully without it.',
  'runtime-missing': 'Ollama does not appear to be installed on this computer.',
  'runtime-stopped': 'Ollama is installed but not running.',
  'runtime-unreachable': 'Cannot reach the local AI runtime at the configured endpoint.',
  'no-models': 'Ollama is running but has no models installed. Download one to use the mentor offline.',
  'no-model-selected': 'Choose one of your installed models.',
  'model-not-downloaded': 'The selected model is not installed in Ollama.',
  ready: 'Ready. Everything runs on this computer.',
};

/** Probes the runtime and classifies the situation. Nothing here is simulated: every field comes from a real request. */
export async function computeStatus(s: AiSettings): Promise<AiStatus> {
  const provider = getProvider(s.provider);
  const hardware = detectHardware();
  const base = { settings: s, provider: { id: provider.id, label: provider.label }, hardware, setup: provider.setupSteps() };
  if (!s.enabled) return { ...base, phase: 'disabled', message: MESSAGES.disabled, runtime: { state: 'unreachable' }, models: [], selected: null, recommendations: recommend(hardware, []) };

  const probe = await provider.probe(s.endpoint);
  if (!probe.reachable) {
    const installed = provider.installed();
    const state = installed === false ? 'not-installed' : installed === true ? 'installed-not-running' : 'unreachable';
    const phase: Phase = state === 'not-installed' ? 'runtime-missing' : state === 'installed-not-running' ? 'runtime-stopped' : 'runtime-unreachable';
    return { ...base, phase, message: MESSAGES[phase], runtime: { state, error: probe.error }, models: [], selected: null, recommendations: recommend(hardware, []) };
  }
  let models: ModelInfo[] = [];
  try { models = await provider.listModels(s.endpoint); } catch (e) { return { ...base, phase: 'runtime-unreachable', message: (e as Error).message, runtime: { state: 'unreachable', version: probe.version, error: (e as Error).message }, models: [], selected: null, recommendations: recommend(hardware, []) }; }
  const loaded = new Set(await provider.loadedModels(s.endpoint));
  models = models.map((m) => ({ ...m, loaded: loaded.has(m.name) }));
  const runtime = { state: 'running' as const, version: probe.version };
  const recommendations = recommend(hardware, models);
  if (!models.length) return { ...base, phase: 'no-models', message: MESSAGES['no-models'], runtime, models, selected: null, recommendations };
  if (!s.model) return { ...base, phase: 'no-model-selected', message: MESSAGES['no-model-selected'], runtime, models, selected: null, recommendations };
  const have = models.find((m) => m.name === s.model);
  if (!have) return { ...base, phase: 'model-not-downloaded', message: `${MESSAGES['model-not-downloaded']} (${s.model})`, runtime, models, selected: { name: s.model, downloaded: false }, recommendations };
  let details: ModelDetails | undefined; try { details = await provider.showModel(s.endpoint, s.model); } catch { /* details are optional */ }
  return { ...base, phase: 'ready', message: MESSAGES.ready, runtime, models, selected: { name: s.model, downloaded: true, details }, recommendations };
}

export { AiError };
