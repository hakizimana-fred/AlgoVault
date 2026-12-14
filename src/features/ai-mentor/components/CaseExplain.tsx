import { useCallback, useEffect, useRef, useState } from 'react';
import { streamChat } from '../lib/ai-api.ts';
import { Markdown } from '../lib/markdown.tsx';

export interface CaseFacts { index: number; name?: string; status: string; input: string; expected: string; actual?: string; error?: string }
export interface CaseWorkspace { code: string; language: string }
interface State { text: string; phase: 'streaming' | 'done' | 'error'; error?: string }

const clip = (s: string, n = 300) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** Asks the local mentor (Debug mode) why one failing case fails, grounded in the learner's current code. Starts once per run; the reply is kept until the results are replaced. */
export function useCaseExplanation(problemId: number, facts: CaseFacts, getWorkspace: () => CaseWorkspace) {
  const [state, setState] = useState<State | null>(null);
  const ac = useRef<AbortController | null>(null); const askedWith = useRef('');
  useEffect(() => () => ac.current?.abort(), []);
  const start = useCallback(() => {
    const w = getWorkspace();
    if (ac.current && askedWith.current === w.code) return; // already asked about exactly this code
    ac.current?.abort(); askedWith.current = w.code;
    const a = new AbortController(); ac.current = a;
    setState({ text: '', phase: 'streaming' });
    const message = `Case ${facts.index + 1}${facts.name ? ` (${facts.name})` : ''} ${facts.status === 'failed' ? 'gives the wrong answer' : `ended with a ${facts.status}`} on my current code.\nInput: ${clip(facts.input)}\nExpected: ${clip(facts.expected)}\n${facts.actual !== undefined ? `Actual: ${clip(facts.actual)}\n` : ''}${facts.error ? `Error: ${clip(facts.error)}\n` : ''}Briefly explain what I could be doing wrong and why this case fails, point to the part of my code responsible, and give a hint toward the fix. Do not rewrite my solution.`;
    streamChat({ scope: 'problem', problemId, mode: 'debug', message, code: w.code, language: w.language, noHistory: true }, (e) => {
      if (e.t === 'delta') setState((s) => (s ? { ...s, text: s.text + e.text } : s));
      else if (e.t === 'done') setState({ text: e.message.content, phase: 'done' });
      else if (e.t === 'error') setState((s) => ({ text: s?.text ?? '', phase: 'error', error: e.message }));
    }, a.signal).catch((err: Error) => setState({ text: '', phase: 'error', error: err.message }));
  }, [problemId, facts, getWorkspace]);
  return { state, start };
}

export function ExplanationBody({ state }: { state: State | null }) {
  if (!state) return null;
  return (
    <div aria-live="polite" aria-busy={state.phase === 'streaming'}>
      {state.text ? <Markdown text={state.text} /> : state.phase === 'streaming' ? <p className="cursor-blink text-muted">Reading your code against this case…</p> : null}
      {state.phase === 'streaming' && state.text && <p className="text-[11px] text-muted">writing…</p>}
      {state.phase === 'error' && <p className="mt-1 text-[12px] text-warn">⚠ {state.error}</p>}
      {state.phase === 'done' && <p className="mt-1 text-[11px] text-muted">From your local mentor, based on this run. Press Run again to check a fix.</p>}
    </div>
  );
}
