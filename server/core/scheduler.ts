// Spaced-repetition scheduler. Pure functions: no I/O, no clock access (callers pass `today`).

export type Rating = 'again' | 'hard' | 'good' | 'easy';
export interface ReviewState { step: number; ease: number; lapses: number; intervalDays: number }
export interface SchedulerConfig { intervals: number[]; minEase: number; maxIntervalDays: number }

export const DEFAULT_SCHEDULER: SchedulerConfig = { intervals: [1, 3, 7, 14], minEase: 1.3, maxIntervalDays: 365 };
export const INITIAL_EASE = 2.0;

/** Interval for a given step: the configured ladder first, then geometric growth by `ease`. */
export function intervalForStep(step: number, ease: number, cfg: SchedulerConfig): number {
  const { intervals } = cfg;
  if (step < intervals.length) return intervals[Math.max(0, step)]!;
  const last = intervals[intervals.length - 1]!;
  return Math.min(cfg.maxIntervalDays, Math.round(last * Math.pow(ease, step - intervals.length + 1)));
}

export function firstReview(cfg: SchedulerConfig): ReviewState {
  return { step: 0, ease: INITIAL_EASE, lapses: 0, intervalDays: intervalForStep(0, INITIAL_EASE, cfg) };
}

export function applyRating(s: ReviewState, rating: Rating, cfg: SchedulerConfig): ReviewState {
  switch (rating) {
    case 'again': {
      const ease = Math.max(cfg.minEase, s.ease - 0.2);
      return { step: 0, ease, lapses: s.lapses + 1, intervalDays: intervalForStep(0, ease, cfg) };
    }
    case 'hard': {
      const ease = Math.max(cfg.minEase, s.ease - 0.15);
      return { step: s.step, ease, lapses: s.lapses, intervalDays: Math.max(1, Math.round(intervalForStep(s.step, ease, cfg) * 0.8)) };
    }
    case 'good': {
      const step = s.step + 1;
      return { step, ease: s.ease, lapses: s.lapses, intervalDays: intervalForStep(step, s.ease, cfg) };
    }
    case 'easy': {
      const step = s.step + 2;
      const ease = s.ease + 0.15;
      return { step, ease, lapses: s.lapses, intervalDays: intervalForStep(step, ease, cfg) };
    }
  }
}

export function localDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const dt = new Date(y, m - 1, d + days); // local calendar arithmetic (DST-safe)
  return localDate(dt);
}

export function parseIntervals(text: string): number[] | undefined {
  const parts = text.split(/[,\s]+/).filter(Boolean).map(Number);
  if (!parts.length || parts.some((n) => !Number.isInteger(n) || n < 1 || n > 365)) return undefined;
  return parts;
}
