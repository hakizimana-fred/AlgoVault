// Local AI Mentor: types and pure rules shared by the service and the UI.
// Nothing here talks to a model. The hint rules are a deterministic state machine so "can the learner ask for level N now?"
// never depends on what a model says.

export const MENTOR_MODES = ['ask', 'hint', 'socratic', 'debug', 'review', 'complexity', 'dp', 'concept', 'visual'] as const;
export type MentorMode = (typeof MENTOR_MODES)[number];
export type Scope = 'problem' | 'concept' | 'complexity';

export interface ModeInfo { id: MentorMode; label: string; blurb: string; scopes: Scope[] }
export const MODE_INFO: ModeInfo[] = [
  { id: 'hint', label: 'Hints', blurb: 'Progressive hints, one level at a time. Never jumps ahead of the level you pick.', scopes: ['problem'] },
  { id: 'socratic', label: 'Socratic', blurb: 'Asks questions about your own approach and code instead of answering.', scopes: ['problem'] },
  { id: 'debug', label: 'Debug', blurb: 'Reads your code, compiler output and failed tests and explains what is wrong, without rewriting it.', scopes: ['problem'] },
  { id: 'review', label: 'Review', blurb: 'Code review: confirmed bugs vs possible concerns, trade-offs, an optional alternative to compare.', scopes: ['problem'] },
  { id: 'complexity', label: 'Complexity', blurb: 'Time and space analysis, checked against a static analysis of your code.', scopes: ['problem', 'complexity'] },
  { id: 'dp', label: 'DP mentor', blurb: 'Derive state, transition, base cases and order for dynamic programming.', scopes: ['problem', 'concept'] },
  { id: 'visual', label: 'Visualize', blurb: 'Plans a visualization; AlgoVault’s own engine draws it.', scopes: ['problem', 'concept'] },
  { id: 'concept', label: 'Concept teacher', blurb: 'Structured lessons on a topic at the depth you choose.', scopes: ['concept', 'problem'] },
  { id: 'ask', label: 'Ask', blurb: 'Free question with the problem and your code as context.', scopes: ['problem', 'concept', 'complexity'] },
];

// ---------------------------------------------------------------- hints
export type HintLevel = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export interface HintLevelInfo { level: HintLevel; name: string; blurb: string; revealsSolution: boolean }
export const HINT_LEVELS: HintLevelInfo[] = [
  { level: 1, name: 'Gentle nudge', blurb: 'An observation worth noticing. No technique named.', revealsSolution: false },
  { level: 2, name: 'Direction', blurb: 'A general direction to think in.', revealsSolution: false },
  { level: 3, name: 'Pattern discovery', blurb: 'Which pattern may apply, and why.', revealsSolution: false },
  { level: 4, name: 'Approach derivation', blurb: 'Guided derivation; the last step stays yours.', revealsSolution: false },
  { level: 5, name: 'Pseudocode', blurb: 'Structured pseudocode of the algorithm.', revealsSolution: true },
  { level: 6, name: 'Deep explanation', blurb: 'The full solution with correctness and complexity.', revealsSolution: true },
  { level: 7, name: 'Implementation review', blurb: 'Review of your own code and how to improve it.', revealsSolution: false },
];
export const levelInfo = (l: number): HintLevelInfo => HINT_LEVELS[Math.min(7, Math.max(1, l)) - 1]!;

export interface HintState { hintsRequested: number; maxLevel: number; fullSolution: boolean; strictPaused: boolean; approach: string; firstHintAt: string | null }
/** What the service knows about the learner's attempt at the moment of the request. */
export interface HintFacts { attempts: number; codeChanged: boolean }
export type HintDecision = { ok: true; needsConfirm: boolean } | { ok: false; reason: string; next: string };

export const MIN_APPROACH_CHARS = 40;

/**
 * Strict Learning Mode, in plain rules:
 *  - levels 1-2 are always available;
 *  - level 3+ needs a real attempt (changed code that was run) or a written approach;
 *  - levels 5-6 (implementation guidance) need a written approach;
 *  - the ladder goes up one rung at a time (asking again for a level already used is always fine);
 *  - level 7 reviews the learner's code, so it needs code that differs from the starter and one run.
 * Outside strict mode (or when the learner paused it for this problem) any level is allowed, but levels 5-6 ask for confirmation
 * so a full solution is never delivered by a mis-click. Requesting help is never refused without saying what unlocks it.
 */
export function decideHint(level: number, st: HintState, facts: HintFacts, strict: boolean): HintDecision {
  if (!Number.isInteger(level) || level < 1 || level > 7) return { ok: false, reason: 'Hint levels run from 1 to 7.', next: 'Pick a level from the ladder.' };
  const reveals = levelInfo(level).revealsSolution;
  if (!strict || st.strictPaused) return { ok: true, needsConfirm: reveals };
  const approachOk = st.approach.trim().length >= MIN_APPROACH_CHARS;
  if (level === 7) {
    if (!facts.codeChanged || facts.attempts < 1) return { ok: false, reason: 'Implementation review needs your own code to review: write something and press Run once.', next: 'Write an attempt, run it, then ask again. Lower hint levels are open now.' };
    return { ok: true, needsConfirm: false };
  }
  if (level > st.maxLevel + 1) return { ok: false, reason: `Strict Learning Mode raises help one level at a time. You are at level ${st.maxLevel}, so level ${st.maxLevel + 1} is next.`, next: `Ask for level ${st.maxLevel + 1}, or pause Strict Learning Mode for this problem if you want to choose freely.` };
  if (level >= 3 && !(approachOk || (facts.codeChanged && facts.attempts >= 1))) return { ok: false, reason: 'Before pattern-level help, show the mentor what you have tried: change the starter code and run it once, or write your approach in a few sentences.', next: 'Levels 1 and 2 are available now.' };
  if (level >= 5 && !approachOk) return { ok: false, reason: 'Before pseudocode or a full explanation, write your approach in your own words (at least a couple of sentences). It makes the help land much better.', next: 'Write the approach in the box above the ladder. Even a partial idea is fine.' };
  return { ok: true, needsConfirm: reveals };
}

// ---------------------------------------------------------------- settings
export type ExplainLevel = 'beginner' | 'intermediate' | 'advanced' | 'math' | 'code' | 'visual';
export const EXPLAIN_LEVELS: ExplainLevel[] = ['beginner', 'intermediate', 'advanced', 'math', 'code', 'visual'];

export interface AiSettings {
  enabled: boolean; provider: 'ollama'; endpoint: string; model: string;
  temperature: number; maxTokens: number; contextWindow: number; strictMode: boolean;
}
export const DEFAULT_AI: AiSettings = { enabled: true, provider: 'ollama', endpoint: 'http://127.0.0.1:11434', model: '', temperature: 0.3, maxTokens: 1024, contextWindow: 4096, strictMode: true };

/** Only the learner's own machine may host the model: code and learning data never leave it. */
export function loopbackEndpoint(raw: string): URL | null {
  let u: URL; try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  const h = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (h !== 'localhost' && h !== '127.0.0.1' && h !== '::1') return null;
  return u;
}
const clampN = (n: unknown, lo: number, hi: number, d: number): number => (typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d);
export function sanitizeAi(raw: Partial<AiSettings> | undefined): AiSettings {
  const r = raw ?? {};
  const u = typeof r.endpoint === 'string' ? loopbackEndpoint(r.endpoint) : null;
  return {
    enabled: r.enabled !== false, provider: 'ollama',
    endpoint: u ? u.origin : DEFAULT_AI.endpoint,
    model: typeof r.model === 'string' && /^[\w.\-:/]{0,120}$/.test(r.model) ? r.model : '',
    temperature: Math.round(clampN(r.temperature, 0, 1.5, DEFAULT_AI.temperature) * 100) / 100,
    maxTokens: Math.round(clampN(r.maxTokens, 64, 8192, DEFAULT_AI.maxTokens)),
    contextWindow: Math.round(clampN(r.contextWindow, 1024, 131072, DEFAULT_AI.contextWindow)),
    strictMode: r.strictMode !== false,
  };
}

// ---------------------------------------------------------------- runtime status
export type Phase = 'disabled' | 'runtime-missing' | 'runtime-stopped' | 'runtime-unreachable' | 'no-models' | 'no-model-selected' | 'model-not-downloaded' | 'ready';
export interface ModelInfo { name: string; sizeBytes: number; family?: string; parameterSize?: string; quantization?: string; modifiedAt?: string; loaded?: boolean }
export interface ModelDetails { name: string; contextLength?: number; family?: string; parameterSize?: string; quantization?: string; capabilities?: string[] }
export interface HardwareInfo { totalMemGb: number; cpuThreads: number; cpuModel: string; gpu?: { name: string; vramGb: number } }
export interface Recommendation { model: string; why: string; approxDownloadGb: number; installed: boolean }
export interface AiStatus {
  phase: Phase; message: string; setup: string[];
  settings: AiSettings; provider: { id: string; label: string };
  runtime: { state: 'running' | 'installed-not-running' | 'not-installed' | 'unreachable'; version?: string; error?: string };
  models: ModelInfo[]; selected: { name: string; downloaded: boolean; details?: ModelDetails } | null;
  hardware: HardwareInfo; recommendations: Recommendation[];
}

// ---------------------------------------------------------------- conversation / responses
export interface Warning { kind: 'unverified-pass-claim' | 'truncated' | 'complexity-disagrees' | 'empty'; message: string }
export interface ComplexityCheck { time: string; space: string; confidence: 'low' | 'medium'; reasons: string[]; assumptions: string[]; claims: { text: string; kind: 'time' | 'space'; verdict: 'consistent' | 'disagrees' | 'unchecked' }[] }
export interface MessageMeta {
  model?: string; hintLevel?: number; warnings?: Warning[]; partial?: boolean; error?: string; promptTokens?: number; outputTokens?: number; totalMs?: number;
  context?: { sections: { name: string; chars: number; truncated: boolean }[]; approxTokens: number; stale: boolean; ground: string };
  codeHash?: string; plan?: VisualPlan; alternative?: { code: string }; complexity?: ComplexityCheck; explain?: ExplainLevel; topic?: string;
}
export interface ChatMessage { id: number; role: 'user' | 'assistant'; mode: MentorMode; content: string; meta: MessageMeta; createdAt: string }
export interface Conversation { id: number; scope: Scope; problemId: number | null; topic: string; title: string; createdAt: string; updatedAt: string; messageCount?: number }

// ---------------------------------------------------------------- visual plans (validated structured output)
export const PLAN_STRUCTURES = ['hashmap', 'stack', 'queue', 'heap', 'bst', 'trie', 'graph', 'linkedlist', 'dsu'] as const;
export const PLAN_DP = ['stairs', 'coins', 'lcs', 'knapsack', 'grid', 'edit'] as const;
export type VisualPlan =
  | { kind: 'trace'; testIndex: number; narration: string[] }
  | { kind: 'dp'; problem: (typeof PLAN_DP)[number]; narration: string[] }
  | { kind: 'ds'; structure: (typeof PLAN_STRUCTURES)[number]; ops: { op: string; args: (string | number)[] }[]; narration: string[] };
