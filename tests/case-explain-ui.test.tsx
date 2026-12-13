// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResultsPanel } from '../src/components/ResultsPanel.tsx';
import type { RunResult } from '../shared/types.ts';
import type { ProblemSummary } from '../src/lib/api.ts';

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

const result = {
  status: 'WRONG_ANSWER', passed: 1, total: 2, wallMs: 5, totalDurationMs: 1, diagnostics: [], isolation: 'test',
  results: [
    { index: 0, status: 'passed', input: [1], expected: true, actual: true },
    { index: 1, status: 'failed', input: [[1, 2, 3, 4]], expected: false, actual: true },
  ],
} as unknown as RunResult;
const problem = { id: 217, title: 'Contains Duplicate' } as ProblemSummary;
const stream = (...lines: object[]) => new Response(lines.map((l) => JSON.stringify(l)).join('\n') + '\n', { status: 200 });

describe('hover explanation of a failing case', () => {
  it('asks the mentor about that case only after a short hover, and shows the reply', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => stream({ t: 'delta', text: 'You never **reset** the flag.' }, { t: 'done', message: { id: 1, role: 'assistant', content: 'You never **reset** the flag.', meta: {} } }));
    render(<ResultsPanel result={result} running={null} problem={problem} kind="run" testsAreLocal={2} explainer={{ problemId: 217, getWorkspace: () => ({ code: 'let seen = true;', language: 'typescript' }) }} />);
    const row = screen.getByText('Case 2').closest('li')!;
    fireEvent.mouseEnter(row); fireEvent.mouseLeave(row);
    await new Promise((r) => setTimeout(r, 700)); expect(fetchMock).not.toHaveBeenCalled(); // left before the delay: nothing is asked
    fireEvent.mouseEnter(screen.getByText('Case 2').closest('li')!);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1), { timeout: 2000 });
    const body = JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string);
    expect(body).toMatchObject({ scope: 'problem', problemId: 217, mode: 'debug', code: 'let seen = true;' });
    expect(body.message).toContain('Case 2'); expect(body.message).toContain('[[1,2,3,4]]'); expect(body.message).toContain('Expected: false');
    await waitFor(() => expect(screen.getByRole('tooltip').textContent).toContain('reset'));
  });
  it('never offers an explanation for a passing case or without an explainer', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const { rerender } = render(<ResultsPanel result={result} running={null} problem={problem} kind="run" testsAreLocal={2} explainer={{ problemId: 217, getWorkspace: () => ({ code: '', language: 'typescript' }) }} />);
    fireEvent.mouseEnter(screen.getByText('Case 1').closest('li')!);
    rerender(<ResultsPanel result={result} running={null} problem={problem} kind="run" testsAreLocal={2} />);
    fireEvent.mouseEnter(screen.getByText('Case 2').closest('li')!);
    await new Promise((r) => setTimeout(r, 800)); expect(fetchMock).not.toHaveBeenCalled(); expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
