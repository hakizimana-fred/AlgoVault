import type { Diagnostic, Finding, Language, RunResult } from '../../shared/types.ts';
import type { TraceResult } from '../../shared/trace.ts';
import type { CoachStepView } from '../../shared/coach.ts';
import type { AiSettings } from '../../shared/ai.ts';

export interface ProblemSummary {
  id: number; title: string; slug: string; url: string; difficulty: 'Easy' | 'Medium' | 'Hard'; topic: string; patterns: string[]; metadata: string; premium: boolean;
  status: 'unseen' | 'attempted' | 'solved_independent' | 'solved_hints'; bookmarked: boolean; runs: number; submits: number; acceptedSubmits: number;
  lastActivityAt: string | null; firstSolvedAt: string | null; secondsSpent: number; reviewDue: string | null; reviewStep: number | null; hasTests: boolean; solvedIn: Language[];
}
export interface TestView { index: number; name?: string; input: unknown; expected: unknown }
export interface ProblemDetail {
  problem: ProblemSummary;
  statement: { body: string; source: string; updated_at: string } | null;
  content: { summary: string; hints: string[]; constraints?: string[]; starter: string; starterJs: string; starterPy: string; tests: TestView[]; spec: { kind: 'function' | 'design'; fn: string; params: { name: string; type: string }[]; returns: { type: string } } } | null;
  drafts: { language: Language; mode: string; code: string; updatedAt: string }[];
  notes: Notes; review: ReviewRow | null;
}
export interface Notes {
  initial_approach: string; final_approach: string; insights: string; mistakes: string; time_complexity: string; space_complexity: string; alternatives: string; updatedAt?: string | null;
}
export interface ReviewRow { problemId: number; dueDate: string; step: number; ease: number; lapses: number; intervalDays: number; lastReviewedAt: string | null }
export interface SubmissionSummary { id: number; kind: string; mode: string; language: string; status: string; passed: number; total: number; measuredMs: number | null; usedHints: boolean; createdAt: string }
export interface SubmissionDetail extends SubmissionSummary { code: string; results: RunResult['results']; diagnostics: Diagnostic[]; message: string | null }
export interface Settings {
  theme: 'dark' | 'light'; fontSize: number; tabSize: number; wordWrap: boolean; minimap: boolean; vimMode: boolean; defaultLanguage: Language; typeCheck: boolean;
  limits: { perTestMs: number; totalMs: number; memoryMb: number; outputKb: number }; reviewIntervals: string; backupIntervalHours: number; backupKeep: number;
  ai: AiSettings;
}
export interface Dashboard {
  total: number; withTests: number; attempted: number; solvedIndependent: number; solvedHints: number; solvedUnique: number; reviewsDue: number;
  streak: { current: number; longest: number; activeToday: boolean };
  recent: { id: number; problemId: number; title: string; kind: string; status: string; passed: number; total: number; createdAt: string }[];
  topics: { topic: string; total: number; attempted: number; solved: number; independent: number }[];
  weakTopics: { topic: string; submits: number; acceptedRate: number; hintSolves: number; solved: number }[];
  next: { problemId: number; title: string; reason: string } | null; totalSeconds: number;
  languages?: { counts: Record<Language, number>; pythonTodo: number };
}
export interface Status { app: string; version: string; dataDir: string; dbPath: string; backupDir: string; isolation: string; isolated: boolean; node: string; notice: string | null; problemsWithTests: number; today: string; python?: { ok: boolean; reason?: string } }

export interface CoachView {
  steps: CoachStepView[]; hasAuthoredGuide: boolean; level: number; maxLevel: number; answers: Record<string, string>; revealed: string[]; references: Record<string, string>;
  templates: { id: string; name: string; recognize: string[]; whenUseful: string; whyItWorks: string; pitfalls: string[]; complexity: string }[];
}

export interface SkillStatusView { skill: string; state: 'Unknown' | 'Learning' | 'Developing' | 'Proficient' | 'Mastered'; confidence: 'none' | 'low' | 'moderate' | 'high'; weight: number; rate: number | null; evidenceCount: number; because: string[]; next: string }
export interface WeaknessView { id: string; kind: 'demonstrated' | 'watch'; skill?: string; title: string; evidence: string[]; advice: string; action?: { label: string; href: string } }
export interface RecommendationView { kind: string; title: string; reason: string; evidence: string[]; href: string; problemId?: number }
export interface LearningSummary { skills: SkillStatusView[]; stage: { n: number; name: string; missing: string[] }; strengths: { skill: string; state: string; why: string }[]; weaknesses: WeaknessView[]; recommendations: RecommendationView[]; diagnosticTaken: boolean; evidenceCount: number }
export interface DiagQuestionView { id: string; stage: number; skill: string; question: string; code?: string; options: string[] }
export interface DiagResult { correct: number; total: number; perQuestion: { id: string; skill: string; stage: number; chosen: number; correct: boolean; answer: number; explanation: string }[]; perStage: { stage: number; correct: number; total: number }[]; startStage: number; advice: string; takenAt?: string }

export class ApiError extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status; } }

export async function call<T>(method: string, path: string, body?: unknown, extra: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { method, headers: { 'Content-Type': 'application/json', 'X-AlgoVault': '1' }, body: body === undefined ? undefined : JSON.stringify(body), ...extra });
  } catch {
    throw new ApiError(0, 'Cannot reach the local AlgoVault service. Is it running?');
  }
  const text = await res.text();
  let json: unknown; try { json = JSON.parse(text); } catch { json = text; }
  if (!res.ok) throw new ApiError(res.status, (json as { error?: string })?.error ?? `HTTP ${res.status}`);
  return json as T;
}

export const api = {
  status: () => call<Status>('GET', '/api/status'),
  problems: () => call<ProblemSummary[]>('GET', '/api/problems'),
  problem: (id: number) => call<ProblemDetail>('GET', `/api/problems/${id}`),
  saveDraft: (id: number, language: Language, mode: string, code: string, keepalive = false) =>
    call<{ savedAt: string }>('PUT', `/api/problems/${id}/draft`, { language, mode, code }, { keepalive }),
  run: (id: number, body: { language: Language; code: string; mode: string; indices?: number[]; custom?: { input: unknown }[]; usedHints?: boolean }) =>
    call<{ result: RunResult; submissionId: number; findings: Finding[] }>('POST', `/api/problems/${id}/run`, body),
  submit: (id: number, body: { language: Language; code: string; mode: string; usedHints: boolean }) =>
    call<{ result: RunResult; submissionId: number; review?: ReviewRow; findings: Finding[] }>('POST', `/api/problems/${id}/submit`, body),
  trace: (id: number, body: { code: string; index?: number; custom?: unknown }) => call<TraceResult>('POST', `/api/problems/${id}/trace`, body),
  coach: (id: number, level?: number) => call<CoachView>('GET', `/api/problems/${id}/coach${level === undefined ? '' : `?level=${level}`}`),
  coachLevel: (id: number, level: number) => call<unknown>('POST', `/api/problems/${id}/coach/level`, { level }),
  coachAnswer: (id: number, step: string, answer: string) => call<unknown>('PUT', `/api/problems/${id}/coach/answer`, { step, answer }),
  coachReveal: (id: number, step: string) => call<{ step: string; reference: string }>('POST', `/api/problems/${id}/coach/reveal`, { step }),
  learnEvent: (kind: 'finding_hint' | 'finding_detail', problemId: number, detail?: unknown) => call<unknown>('POST', '/api/learn-events', { kind, problemId, detail }),
  submissions: (id: number, mode?: string) => call<SubmissionSummary[]>('GET', `/api/problems/${id}/submissions${mode ? `?mode=${mode}` : ''}`),
  submission: (id: number) => call<SubmissionDetail>('GET', `/api/submissions/${id}`),
  saveNotes: (id: number, notes: Partial<Notes>) => call<Notes>('PUT', `/api/problems/${id}/notes`, notes),
  saveStatement: (id: number, body: string, source: string) => call<{ ok: true }>('PUT', `/api/problems/${id}/statement`, { body, source }),
  bookmark: (id: number, value: boolean) => call<{ bookmarked: boolean }>('PUT', `/api/problems/${id}/bookmark`, { value }),
  time: (id: number, seconds: number) => call<{ ok: true }>('POST', `/api/problems/${id}/time`, { seconds }),
  rate: (id: number, rating: 'again' | 'hard' | 'good' | 'easy') => call<ReviewRow>('POST', `/api/problems/${id}/review`, { rating }),
  dueReviews: () => call<(ReviewRow & { title?: string; hasTests: boolean })[]>('GET', '/api/reviews/due'),
  dashboard: () => call<Dashboard>('GET', '/api/dashboard'),
  learning: () => call<LearningSummary>('GET', '/api/learning'),
  diagnostic: () => call<{ questions: DiagQuestionView[]; last: DiagResult | null }>('GET', '/api/diagnostic'),
  submitDiagnostic: (answers: Record<string, number>) => call<DiagResult>('POST', '/api/diagnostic', { answers }),
  settings: () => call<Settings>('GET', '/api/settings'),
  saveSettings: (s: Partial<Settings>) => call<Settings>('PUT', '/api/settings', s),
  backups: () => call<{ name: string; bytes: number; mtime: string }[]>('GET', '/api/backups'),
  createBackup: () => call<{ path: string }>('POST', '/api/backups', {}),
  restore: (data: unknown) => call<{ safetyBackup: string; rows: number }>('POST', '/api/restore', data),
};

export const fmtMs = (ms: number | null | undefined): string => (ms === null || ms === undefined ? '—' : ms < 1 ? `${ms.toFixed(2)} ms` : ms < 100 ? `${ms.toFixed(1)} ms` : `${Math.round(ms)} ms`);
export const fmtDuration = (sec: number): string => { const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60); return h ? `${h}h ${m}m` : m ? `${m}m` : `${sec}s`; };
export const fmtDate = (iso: string | null): string => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
