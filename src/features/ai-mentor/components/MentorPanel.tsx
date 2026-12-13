import { useCallback, useEffect, useRef, useState } from 'react';
import { EXPLAIN_LEVELS, MODE_INFO, type Conversation, type ExplainLevel, type MentorMode, type Scope } from '../../../../shared/ai.ts';
import { useAiStatus, useMentorChat } from '../hooks/use-mentor-chat.ts';
import { ai } from '../lib/ai-api.ts';
import { fmtDate } from '../../../lib/api.ts';
import { ConversationView } from './ConversationView.tsx';
import { DpDeriver } from './DpDeriver.tsx';
import { HintLadder } from './HintLadder.tsx';
import { Unavailable } from './Unavailable.tsx';

const QUICK: Partial<Record<MentorMode, string[]>> = {
  ask: ['What is the bottleneck in my approach?', 'What edge cases should I test?'],
  socratic: ['I think the idea is… (explain my approach and quiz me)', 'Ask me about my code.'],
  debug: ['Why is my solution failing?', 'Find the bug without rewriting my code.', 'Help me understand this failing test.', 'Can you help me identify an off-by-one error?', 'Does my solution handle duplicate values?'],
  complexity: ['Explain the time complexity of my code.', 'Explain the auxiliary space complexity.', 'Identify the dominant operation.', 'Do the nested loops really imply O(n²)?', 'Help me optimize this solution.'],
  concept: ['Explain this concept step by step.', 'Give me a short practice challenge.'],
  visual: ['Show how a hash map solves Two Sum.', 'Walk through BFS on a small graph.', 'Show how a stack works for matching brackets.'],
  review: [],
};
const PLACEHOLDER: Partial<Record<MentorMode, string>> = { concept: 'Which concept? e.g. sliding window, heaps, backtracking…', socratic: 'Say what you think, or ask to be quizzed…', visual: 'What should be visualized?', debug: 'What are you seeing?', complexity: 'What would you like analysed?' };

export interface MentorPanelProps {
  scope: Scope; problemId?: number; topic?: string; defaultMode?: MentorMode; modes?: MentorMode[];
  getWorkspace: () => { code: string; language: string };
  /** bump `key` to switch the panel to `mode` (used by the "I'm stuck" button) */
  focus?: { mode: MentorMode; key: number };
  onVisualizeTrace?: (testIndex: number) => void; onAssisted?: () => void;
}

export function MentorPanel({ scope, problemId, topic = '', defaultMode, modes, getWorkspace, focus, onVisualizeTrace, onAssisted }: MentorPanelProps) {
  const { status, error: statusError, refresh } = useAiStatus();
  const chat = useMentorChat(scope, problemId, topic);
  const available = MODE_INFO.filter((m) => m.scopes.includes(scope) && (!modes || modes.includes(m.id)));
  const [mode, setMode] = useState<MentorMode>(defaultMode ?? available[0]?.id ?? 'ask');
  const [text, setText] = useState(''); const [explain, setExplain] = useState<ExplainLevel>('intermediate');
  const [trace, setTrace] = useState(true); const [dpLab, setDpLab] = useState('');
  const [ladderKey, setLadderKey] = useState(0); const [convs, setConvs] = useState<Conversation[]>([]);
  const [claim, setClaim] = useState({ time: '', space: '' }); const [claimOut, setClaimOut] = useState<null | Awaited<ReturnType<typeof ai.claim>>>(null); const [claimErr, setClaimErr] = useState('');
  const handled = useRef(0); const busy = !!chat.streaming; const ready = status?.phase === 'ready';
  useEffect(() => { if (focus && focus.key !== handled.current) { handled.current = focus.key; setMode(focus.mode); } }, [focus]);
  const loadConvs = useCallback(() => { void ai.conversations(scope === 'problem' ? problemId : undefined).then((l) => setConvs(l.filter((c) => c.scope === scope && (scope === 'problem' || c.topic === topic)))).catch(() => {}); }, [scope, problemId, topic]);
  useEffect(() => { loadConvs(); }, [loadConvs, chat.messages.length, chat.conversation?.id]);

  const base = () => { const w = getWorkspace(); return { code: w.code, language: w.language, explain, topic: topic || undefined }; };
  const submit = async (message: string, extra: Record<string, unknown> = {}) => {
    const ok = await chat.send({ mode, message, ...base(), includeTrace: mode === 'debug' && trace, dpLab: dpLab || undefined, ...extra });
    if (ok) { setText(''); setLadderKey((k) => k + 1); }
    return ok;
  };
  // In Hints mode the ladder buttons deliver hints; a typed question goes out as an Ask turn (the strict-mode prompt still applies).
  const sendText = () => { if (busy || !ready || (!text.trim() && mode !== 'review')) return; void submit(text, mode === 'hint' ? { mode: 'ask' } : {}); };
  const askHint = async (level: number, confirm: boolean, approach: string) => { const ok = await submit(text, { mode: 'hint', hintLevel: level, confirmSolution: confirm, approach }); if (ok) onAssisted?.(); };
  const checkClaim = async () => {
    setClaimErr(''); setClaimOut(null);
    try { setClaimOut(await ai.claim({ problemId, code: getWorkspace().code, timeClaim: claim.time, spaceClaim: claim.space })); } catch (e) { setClaimErr((e as Error).message); }
  };
  const info = MODE_INFO.find((m) => m.id === mode);
  const needsExplain = ['concept', 'complexity', 'dp', 'ask'].includes(mode);
  const err = chat.error;
  const friendly = err && ({ 'runtime-down': 'The local AI runtime stopped answering.', 'model-missing': 'The selected model is not installed.', 'no-model': 'No model is selected.', 'model-failed': 'The model failed while answering.', disabled: 'The AI Mentor is switched off.' } as Record<string, string>)[err.code];

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-y-auto p-2">
      <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Mentor mode">
        {available.map((m) => <button key={m.id} role="tab" aria-selected={mode === m.id} title={m.blurb} className={`btn !py-0 ${mode === m.id ? 'border-accent text-accent' : ''}`} onClick={() => setMode(m.id)}>{m.label}</button>)}
      </div>
      <p className="text-[11px] text-muted">{info?.blurb} <span title="Everything runs on this computer through your local model.">{ready ? `● ${status!.settings.model} · local` : ''}</span></p>
      <Unavailable status={status} error={statusError} onRecheck={() => void refresh()} compact />

      <div className="flex flex-wrap items-center gap-1 text-[11px]">
        <select className="input max-w-[11rem]" aria-label="Earlier conversations" value={chat.conversation?.id ?? ''} onChange={(e) => void chat.open(Number(e.target.value))}>
          {chat.conversation && !convs.some((c) => c.id === chat.conversation!.id) && <option value={chat.conversation.id}>{chat.conversation.title}</option>}
          {convs.map((c) => <option key={c.id} value={c.id}>{c.title} · {fmtDate(c.updatedAt)}</option>)}
        </select>
        <button className="btn !py-0" onClick={() => void chat.fresh()} disabled={busy}>New</button>
        <button className="btn !py-0" onClick={() => void chat.clear()} disabled={busy || !chat.messages.length} title="Delete this conversation's messages">Clear</button>
        {chat.conversation && chat.messages.length > 0 && <a className="btn !py-0" href={`/api/ai/conversations/${chat.conversation.id}/export`} download>Export</a>}
        <button className="btn !py-0" onClick={() => { if (window.confirm('Delete this conversation permanently?')) void chat.remove(); }} disabled={busy || !chat.conversation}>Delete</button>
        {needsExplain && <label className="ml-auto flex items-center gap-1 text-muted">Depth <select className="input" value={explain} onChange={(e) => setExplain(e.target.value as ExplainLevel)}>{EXPLAIN_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}</select></label>}
      </div>

      {mode === 'hint' && problemId !== undefined && <HintLadder problemId={problemId} getCode={() => getWorkspace().code} busy={busy || !ready} refreshKey={ladderKey} onRequest={(l, c, a) => void askHint(l, c, a)} />}
      {mode === 'dp' && <DpDeriver draftKey={dpLab ? `lab:${dpLab}` : problemId !== undefined ? `p:${problemId}` : `t:${topic.slice(0, 20) || 'free'}`} busy={busy || !ready} labId={dpLab} onLab={setDpLab} onSubmit={(m) => void submit(m)} />}
      {mode === 'complexity' && (
        <section className="space-y-1 rounded border border-line p-2" aria-label="Check my complexity claim">
          <strong>Check your own analysis</strong>
          <div className="flex flex-wrap items-center gap-1">
            <label>Time <input className="input w-28" value={claim.time} onChange={(e) => setClaim({ ...claim, time: e.target.value })} placeholder="O(n log n)" /></label>
            <label>Space <input className="input w-28" value={claim.space} onChange={(e) => setClaim({ ...claim, space: e.target.value })} placeholder="O(1)" /></label>
            <button className="btn" onClick={() => void checkClaim()} disabled={!claim.time.trim() && !claim.space.trim()}>Check against static analysis</button>
          </div>
          {claimErr && <p className="text-bad" role="alert">{claimErr}</p>}
          {claimOut && <div role="status" className="text-[12px]"><p>Time: <b className={claimOut.time === 'consistent' ? 'text-ok' : claimOut.time === 'disagrees' ? 'text-warn' : ''}>{claimOut.time}</b> (analysis: {claimOut.analysis.time}) · Space: <b className={claimOut.space === 'consistent' ? 'text-ok' : claimOut.space === 'disagrees' ? 'text-warn' : ''}>{claimOut.space}</b> (analysis: {claimOut.analysis.space})</p><p className="text-muted">{claimOut.note}</p></div>}
        </section>
      )}
      {mode === 'debug' && <label className="flex items-center gap-1 text-[11px] text-muted"><input type="checkbox" checked={trace} onChange={(e) => setTrace(e.target.checked)} />Include a real execution trace of my first failing test (run in the sandbox)</label>}

      <ConversationView messages={chat.messages} streaming={chat.streaming} code={getWorkspace().code} language={getWorkspace().language} problemId={problemId} onTrace={onVisualizeTrace}
        empty={<div className="p-2 text-muted"><p>{scope === 'problem' ? 'Ask about this problem. The mentor sees the problem, your code, and the real result of your last run.' : 'Ask for an explanation.'}</p>
          {(QUICK[mode] ?? []).length > 0 && <div className="mt-1 flex flex-wrap gap-1">{QUICK[mode]!.map((q) => <button key={q} className="btn !py-0 text-[11px]" disabled={!ready || busy} onClick={() => void submit(q)}>{q}</button>)}</div>}</div>} />

      {err && (
        <div role="alert" className="rounded border border-bad p-2 text-[12px]">
          <p><strong className="text-bad">{friendly ?? 'Could not complete that.'}</strong> {err.message}</p>
          <div className="mt-1 flex gap-1"><button className="btn !py-0" onClick={() => { chat.setError(null); void refresh(); }}>Dismiss and re-check runtime</button>{['runtime-down', 'model-missing', 'no-model', 'model-failed'].includes(err.code) && <a className="btn !py-0" href="#/mentor/settings">AI settings</a>}</div>
        </div>
      )}

      {chat.context && (
        <details className="text-[11px] text-muted">
          <summary className="cursor-pointer">What the mentor saw this turn (~{chat.context.approxTokens} tokens, filtered locally)</summary>
          <ul className="mt-0.5 list-disc pl-5">{chat.context.sections.map((s) => <li key={s.name}>{s.name}: {s.chars} chars{s.truncated ? ' (trimmed to fit)' : ''}</li>)}</ul>
          <p className="mt-0.5">{chat.context.ground}</p>{chat.context.stale && <p className="text-warn">The last run was on earlier code than what is in the editor now.</p>}
        </details>
      )}

      {mode !== 'dp' && (
        <form className="sticky bottom-0 flex items-end gap-1 bg-panel pt-1" onSubmit={(e) => { e.preventDefault(); sendText(); }}>
          <textarea className="input !font-sans min-w-0 flex-1" rows={2} aria-label="Message to the mentor" value={text} disabled={!ready} onChange={(e) => setText(e.target.value)} placeholder={mode === 'hint' ? 'Ask a question, or say where you are stuck and pick a hint level above' : mode === 'review' ? 'Optional: what should the review focus on?' : (PLACEHOLDER[mode] ?? 'Ask the mentor…')}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); sendText(); } }} />
          {busy ? <button type="button" className="btn shrink-0" onClick={chat.cancel}>Stop</button> : <button className="btn btn-primary shrink-0" disabled={!ready || (!text.trim() && mode !== 'review')} title="Ctrl+Enter">{mode === 'review' ? 'Review my code' : 'Send'}</button>}
        </form>
      )}
      {mode === 'dp' && busy && <button type="button" className="btn self-start" onClick={chat.cancel}>Stop</button>}
    </div>
  );
}
