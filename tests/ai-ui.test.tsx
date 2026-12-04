// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MentorPanel } from '../src/features/ai-mentor/components/MentorPanel.tsx';
import { Markdown, highlight, parseMarkdown } from '../src/features/ai-mentor/lib/markdown.tsx';
import { VisualPlanCard } from '../src/features/ai-mentor/components/VisualPlanCard.tsx';
import { ReviewCompare } from '../src/features/ai-mentor/components/ReviewCompare.tsx';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('safe Markdown', () => {
  it('renders model text as inert text: no HTML, no anchors, no images, no event handlers', () => {
    const evil = 'Hello <script>alert(1)</script> <img src=x onerror="alert(2)">\n\n[click me](javascript:alert(3)) and ![pic](http://evil/x.png)\n\n<a href="http://evil">x</a>';
    const { container } = render(<Markdown text={evil} />);
    expect(container.querySelector('script, img, a, iframe, [onerror]')).toBeNull();
    expect(container.textContent).toContain('<script>alert(1)</script>'); expect(container.textContent).toContain('click me');
  });
  it('parses headings, lists, quotes and fenced code (including an unterminated fence)', () => {
    const b = parseMarkdown('# T\n\n- a\n- b\n\n1. one\n2. two\n\n> q\n\n```ts\nlet x = 1;\n```\n\n```\nunterminated');
    expect(b.map((x) => x.k)).toEqual(['h', 'ul', 'ul', 'quote', 'code', 'code']);
    expect(b[1]).toMatchObject({ ordered: false }); expect(b[2]).toMatchObject({ ordered: true });
  });
  it('highlights code lexically and offers a copy button', async () => {
    const t = highlight('const a = "x"; // hi\nreturn 42;', 'ts'); expect(t.filter((x) => x.cls).map((x) => x.cls)).toEqual(['k', 's', 'c', 'k', 'n']);
    const write = vi.fn(async () => {}); Object.assign(navigator, { clipboard: { writeText: write } });
    render(<Markdown text={'```ts\nlet x = 1;\n```'} />); fireEvent.click(screen.getByRole('button', { name: /copy code/i }));
    await waitFor(() => expect(write).toHaveBeenCalledWith('let x = 1;'));
  });
});

describe('visual plan card', () => {
  it('steps through a data-structure plan executed by the deterministic engine', () => {
    render(<VisualPlanCard canTrace={false} plan={{ kind: 'ds', structure: 'stack', ops: [{ op: 'push', args: [1] }, { op: 'push', args: [2] }], narration: ['first', 'second'] }} />);
    expect(screen.getByText(/Pushed 1/)).toBeTruthy(); expect(screen.queryByText(/Pushed 2/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /step/i })); expect(screen.getByText(/Pushed 2/)).toBeTruthy();
    expect(screen.getByText('drawn by AlgoVault’s engine')).toBeTruthy();
  });
  it('hands a trace plan to the existing visualizer', () => {
    const onTrace = vi.fn(); render(<VisualPlanCard canTrace onTrace={onTrace} plan={{ kind: 'trace', testIndex: 2, narration: ['watch the loop'] }} />);
    fireEvent.click(screen.getByRole('button', { name: /trace my code/i })); expect(onTrace).toHaveBeenCalledWith(2);
  });
});

describe('review comparison', () => {
  it('shows the alternative beside the learner\'s code and states that nothing was applied or run', () => {
    render(<ReviewCompare mine={'let a = 1;\nreturn a;'} alternative={'let a = 2;\nreturn a;'} problemId={1} language="typescript" />);
    expect(screen.getByText(/not applied · not run/)).toBeTruthy(); expect(screen.getByText('+ let a = 2;')).toBeTruthy(); expect(screen.getByText('- let a = 1;')).toBeTruthy();
  });
});

describe('MentorPanel when the runtime is not there', () => {
  const stub = (status: object) => vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.startsWith('/api/ai/status')) return new Response(JSON.stringify(status));
    if (url.startsWith('/api/ai/conversations/current')) return new Response(JSON.stringify({ conversation: { id: 1, scope: 'problem', problemId: 1, topic: '', title: 'New conversation', createdAt: '', updatedAt: '' }, messages: [{ id: 1, role: 'assistant', mode: 'ask', content: 'An earlier answer.', meta: {}, createdAt: '' }] }));
    if (url.startsWith('/api/ai/conversations')) return new Response('[]');
    if (url.startsWith('/api/ai/hints')) return new Response(JSON.stringify({ state: { hintsRequested: 0, maxLevel: 0, approach: '' }, strictSetting: true, strictActive: true, facts: {}, levels: [1, 2, 3].map((l) => ({ level: l, name: `L${l}`, blurb: '', revealsSolution: false, decision: l === 1 ? { ok: true, needsConfirm: false } : { ok: false, reason: `locked reason ${l}`, next: 'do this first' } })) }));
    return new Response('{}', { status: 404 });
  }));
  const status = (phase: string, message: string, extra: object = {}) => ({ phase, message, setup: ['Install Ollama from https://ollama.com/download'], settings: { model: 'm', strictMode: true }, provider: { id: 'ollama', label: 'Ollama' }, runtime: { state: 'not-installed' }, models: [], selected: null, hardware: {}, recommendations: [], ...extra });

  it('says exactly why, offers the Coach, keeps history readable and disables sending', async () => {
    stub(status('runtime-missing', 'Ollama does not appear to be installed on this computer.'));
    render(<MentorPanel scope="problem" problemId={1} getWorkspace={() => ({ code: '', language: 'typescript' })} />);
    await waitFor(() => expect(screen.getByText(/Ollama does not appear to be installed/)).toBeTruthy());
    expect(screen.getByText(/The Coach tab has offline/)).toBeTruthy(); expect(screen.getByRole('link', { name: /open ai settings/i })).toBeTruthy();
    await waitFor(() => expect(screen.getByText('An earlier answer.')).toBeTruthy());
    fireEvent.click(screen.getByRole('tab', { name: 'Socratic' })); expect((screen.getByLabelText('Message to the mentor') as HTMLTextAreaElement).disabled).toBe(true);
    expect(screen.queryByText(/● m · local/)).toBeNull(); // never claims a model is available
  });
  it('shows the hint ladder with lock reasons and keeps locked levels disabled', async () => {
    stub(status('ready', 'Ready.', { runtime: { state: 'running', version: '1' } }));
    render(<MentorPanel scope="problem" problemId={1} defaultMode="hint" getWorkspace={() => ({ code: '', language: 'typescript' })} />);
    await waitFor(() => expect(screen.getByText(/locked reason 2/)).toBeTruthy());
    expect((screen.getByRole('button', { name: /Hint level 1/ }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: /Hint level 2/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Strict Learning Mode/)).toBeTruthy();
  });
});
