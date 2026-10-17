import { describe, expect, it } from 'vitest';
import { addDays, applyRating, DEFAULT_SCHEDULER, firstReview, intervalForStep, parseIntervals } from '../server/core/scheduler.ts';
import { computeStreak } from '../server/core/dashboard.ts';

const cfg = DEFAULT_SCHEDULER;

describe('review scheduler', () => {
  it('starts at one day and follows 1/3/7/14 on consecutive "good" ratings', () => {
    let s = firstReview(cfg);
    expect(s.intervalDays).toBe(1);
    const seen = [s.intervalDays];
    for (let i = 0; i < 3; i++) { s = applyRating(s, 'good', cfg); seen.push(s.intervalDays); }
    expect(seen).toEqual([1, 3, 7, 14]);
  });
  it('grows geometrically past the ladder, capped', () => {
    let s = firstReview(cfg);
    for (let i = 0; i < 4; i++) s = applyRating(s, 'good', cfg);
    expect(s.intervalDays).toBe(Math.round(14 * 2));
    for (let i = 0; i < 20; i++) s = applyRating(s, 'good', cfg);
    expect(s.intervalDays).toBe(cfg.maxIntervalDays);
  });
  it('again resets to step 0, counts a lapse and lowers ease (floored)', () => {
    let s = firstReview(cfg);
    s = applyRating(applyRating(s, 'good', cfg), 'good', cfg);
    const a = applyRating(s, 'again', cfg);
    expect(a).toMatchObject({ step: 0, lapses: 1, intervalDays: 1 });
    expect(a.ease).toBeLessThan(s.ease);
    let e = s; for (let i = 0; i < 20; i++) e = applyRating(e, 'again', cfg);
    expect(e.ease).toBe(cfg.minEase);
  });
  it('hard repeats the step with a shorter interval; easy skips ahead and raises ease', () => {
    const s = applyRating(applyRating(firstReview(cfg), 'good', cfg), 'good', cfg); // step 2 (7d)
    expect(applyRating(s, 'hard', cfg)).toMatchObject({ step: 2, intervalDays: 6 });
    const e = applyRating(s, 'easy', cfg);
    expect(e.step).toBe(4); expect(e.ease).toBeGreaterThan(s.ease);
  });
  it('honours custom intervals', () => {
    const c = { ...cfg, intervals: [2, 5] };
    expect(intervalForStep(0, 2, c)).toBe(2);
    expect(intervalForStep(1, 2, c)).toBe(5);
    expect(parseIntervals('2, 5 ,10')).toEqual([2, 5, 10]);
    expect(parseIntervals('0,3')).toBeUndefined();
    expect(parseIntervals('a')).toBeUndefined();
  });
  it('calendar arithmetic is DST-safe', () => {
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('streak', () => {
  it('counts consecutive days ending today or yesterday', () => {
    expect(computeStreak(['2026-10-15', '2026-10-16', '2026-10-17'], '2026-10-17')).toEqual({ current: 3, longest: 3, activeToday: true });
    expect(computeStreak(['2026-10-15', '2026-10-16'], '2026-10-17')).toMatchObject({ current: 2, activeToday: false });
    expect(computeStreak(['2026-10-10', '2026-10-11'], '2026-10-17')).toMatchObject({ current: 0, longest: 2 });
    expect(computeStreak([], '2026-10-17')).toEqual({ current: 0, longest: 0, activeToday: false });
  });
});
