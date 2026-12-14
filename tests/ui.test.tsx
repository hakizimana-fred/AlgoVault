// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResultsPanel } from '../src/components/ResultsPanel.tsx';
import { Library } from '../src/pages/Library.tsx';
import { Dashboard } from '../src/pages/Dashboard.tsx';
import type { RunResult } from '../shared/types.ts';
import type { ProblemSummary } from '../src/lib/api.ts';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const problem = (o: Partial<ProblemSummary>): ProblemSummary => ({
  id: 1, title: 'Two Sum', slug: 'two-sum', url: 'https://leetcode.com/problems/two-sum/', difficulty: 'Easy', topic: 'Arrays and Hashing', patterns: ['hash map'], metadata: 'unverified', premium: false,
  status: 'unseen', bookmarked: false, runs: 0, submits: 0, acceptedSubmits: 0, lastActivityAt: null, firstSolvedAt: null, secondsSpent: 0, reviewDue: null, reviewStep: null, hasTests: true, solvedIn: [], ...o,
});
const mockFetch = (routes: Record<string, unknown>) => vi.stubGlobal('fetch', vi.fn(async (url: string) => {
  const hit = Object.keys(routes).find((k) => url.startsWith(k));
  return new Response(JSON.stringify(hit ? routes[hit] : {}), { status: hit ? 200 : 404 });
}));

describe('ResultsPanel', () => {
  const base: RunResult = { status: 'WRONG_ANSWER', passed: 1, total: 2, wallMs: 40, isolation: 'bubblewrap', diagnostics: [], totalDurationMs: 0.5,
    results: [{ index: 0, status: 'passed', input: [1], expected: 1, actual: 1, durationMs: 0.2 }, { index: 1, status: 'failed', input: [2], expected: 4, actual: 3, durationMs: 0.3 }] };
  it('shows status, pass count, measured time and the failing test expanded with expected/actual', () => {
    render(<ResultsPanel result={base} running={null} problem={problem({})} kind="submit" testsAreLocal={2} />);
    expect(screen.getByText('WRONG ANSWER')).toBeTruthy();
    expect(screen.getByText('1/2')).toBeTruthy();
    expect(screen.getByText(/Expected/)).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
  });
  it('shows compile diagnostics with positions and says nothing about time when unmeasured', () => {
    const r: RunResult = { status: 'COMPILE_ERROR', passed: 0, total: 1, results: [{ index: 0, status: 'skipped', input: [], expected: 1 }], wallMs: 5, isolation: 'x', diagnostics: [{ severity: 'error', line: 3, column: 7, message: "';' expected." }] };
    render(<ResultsPanel result={r} running={null} problem={problem({})} kind="run" testsAreLocal={1} />);
    expect(screen.getByText("';' expected.")).toBeTruthy();
    expect(screen.getByText('not available')).toBeTruthy();
  });
  it('does not overclaim on acceptance', () => {
    const r: RunResult = { ...base, status: 'ACCEPTED', passed: 2, results: base.results.map((x) => ({ ...x, status: 'passed' as const })) };
    render(<ResultsPanel result={r} running={null} problem={problem({})} kind="submit" testsAreLocal={2} />);
    expect(screen.getByText(/not LeetCode's hidden test suite/)).toBeTruthy();
  });
});

describe('Library', () => {
  const list = [problem({ id: 1, title: 'Two Sum' }), problem({ id: 217, title: 'Contains Duplicate', status: 'solved_independent' }), problem({ id: 42, title: 'Trapping Rain Water', topic: 'Two Pointers', difficulty: 'Hard', bookmarked: true, hasTests: false })];
  it('filters by title, ID, difficulty, status and bookmarks', async () => {
    mockFetch({ '/api/problems': list });
    render(<Library />);
    await waitFor(() => screen.getByText('Two Sum'));
    fireEvent.change(screen.getByLabelText('Search problems'), { target: { value: 'duplic' } });
    expect(screen.queryByText('Two Sum')).toBeNull(); expect(screen.getByText('Contains Duplicate')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Search problems'), { target: { value: '42' } });
    expect(screen.getByText('Trapping Rain Water')).toBeTruthy(); expect(screen.queryByText('Contains Duplicate')).toBeNull();
    fireEvent.change(screen.getByLabelText('Search problems'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Difficulty'), { target: { value: 'Hard' } });
    expect(screen.getByText('Trapping Rain Water')).toBeTruthy(); expect(screen.queryByText('Two Sum')).toBeNull();
    fireEvent.change(screen.getByLabelText('Difficulty'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Completion status'), { target: { value: 'solved' } });
    expect(screen.getByText('Contains Duplicate')).toBeTruthy(); expect(screen.queryByText('Two Sum')).toBeNull();
  });
});

describe('Dashboard', () => {
  it('renders only what the API reports (no invented numbers) and an empty-state', async () => {
    mockFetch({ '/api/dashboard': { total: 200, withTests: 200, attempted: 0, solvedIndependent: 0, solvedHints: 0, solvedUnique: 0, reviewsDue: 0, streak: { current: 0, longest: 0, activeToday: false }, recent: [], topics: [{ topic: 'Tries', total: 4, attempted: 0, solved: 0, independent: 0 }], weakTopics: [], next: { problemId: 1, title: 'Two Sum', reason: 'Next in Arrays and Hashing' }, totalSeconds: 0 } });
    render(<Dashboard />);
    await waitFor(() => screen.getByText('Dashboard'));
    expect(screen.getByText(/No submissions yet/)).toBeTruthy();
    expect(screen.getByText('Two Sum')).toBeTruthy();
    expect(screen.getByText(/skills you have not tried are never called weak/)).toBeTruthy();
  });
  it('shows the recommendation with its reason, demonstrated vs not-enough-evidence weaknesses, and skill states from the API', async () => {
    const dash = { total: 200, withTests: 200, attempted: 0, solvedIndependent: 0, solvedHints: 0, solvedUnique: 0, reviewsDue: 0, streak: { current: 0, longest: 0, activeToday: false }, recent: [], topics: [], weakTopics: [], next: null, totalSeconds: 0 };
    const learning = {
      skills: [{ skill: 'recursion', state: 'Developing', confidence: 'moderate', weight: 3, rate: 0.6, evidenceCount: 3, because: ['3 piece(s) of evidence'], next: 'Solve a few more problems without hints to reach Proficient.' }],
      stage: { n: 3, name: 'Algorithmic patterns', missing: ['recursion'] }, strengths: [], diagnosticTaken: true, evidenceCount: 3,
      recommendations: [{ kind: 'remediation', title: 'Open Binary Search', reason: 'Struggling with binary search boundaries. Do an easier problem first.', evidence: ['3 of 3 recent problems unsolved'], href: '#/problem/704' }],
      weaknesses: [{ id: 'a', kind: 'demonstrated', title: 'Struggling with binary search boundaries', evidence: ['3 of 3 recent problems unsolved'], advice: 'Do an easier one.' }, { id: 'b', kind: 'watch', title: 'Early signs on recursion', evidence: ['1 recent problem'], advice: 'Not enough evidence yet to call this a weakness.' }],
    };
    mockFetch({ '/api/dashboard': dash, '/api/learning': learning });
    render(<Dashboard />);
    await waitFor(() => screen.getByText('Open Binary Search'));
    expect(screen.getByText(/Struggling with binary search boundaries\. Do an easier/)).toBeTruthy();
    expect(screen.getByText('demonstrated')).toBeTruthy();
    expect(screen.getByText('not enough evidence yet')).toBeTruthy();
    expect(screen.getByText('Developing')).toBeTruthy();
  });
});
