import { useEffect, useRef, useState } from 'react';
import { MODE_INFO, type ChatMessage, type MessageMeta } from '../../../../shared/ai.ts';
import type { Streaming } from '../hooks/use-mentor-chat.ts';
import { Markdown } from '../lib/markdown.tsx';
import { ReviewCompare } from './ReviewCompare.tsx';
import { VisualPlanCard } from './VisualPlanCard.tsx';

const label = (m: ChatMessage) => `${MODE_INFO.find((x) => x.id === m.mode)?.label ?? m.mode}${m.meta.hintLevel ? ` · level ${m.meta.hintLevel}` : ''}`;

function Complexity({ c }: { c: NonNullable<MessageMeta['complexity']> }) {
  return (
    <details className="my-1 rounded border border-line px-2 py-1" open={c.claims.some((x) => x.verdict === 'disagrees')}>
      <summary className="cursor-pointer text-[12px]">Cross-check: static analysis says time <b>{c.time}</b>, space <b>{c.space}</b> <span className="chip">{c.confidence} confidence · heuristic</span></summary>
      <ul className="mt-1 space-y-0.5 text-[12px]">
        {c.claims.map((x, i) => <li key={i}><span className={x.verdict === 'consistent' ? 'text-ok' : 'text-warn'}>{x.verdict === 'consistent' ? '✓ consistent' : '⚠ differs'}</span> · the mentor’s {x.kind} claim <span className="mono">{x.text}</span></li>)}
        {c.reasons.map((r, i) => <li key={`r${i}`} className="text-muted">{r}</li>)}
        {c.assumptions.map((r, i) => <li key={`a${i}`} className="text-muted">Assumption: {r}</li>)}
      </ul>
      <p className="mt-1 text-[11px] text-muted">Observed running time is not complexity; the Complexity Lab measures real growth.</p>
    </details>
  );
}

function Message({ m, code, language, problemId, onTrace }: { m: ChatMessage; code: string; language: string; problemId?: number; onTrace?: (i: number) => void }) {
  const user = m.role === 'user';
  return (
    <article className={`p-2 ${user ? 'msg-user' : ''}`} aria-label={user ? 'You' : 'Mentor'}>
      <header className="mb-0.5 flex items-center gap-2 text-[11px] text-muted"><strong className="text-fg">{user ? 'You' : 'Mentor'}</strong><span>{label(m)}</span>{!user && m.meta.model && <span className="mono">{m.meta.model}</span>}{m.meta.partial && <span className="chip border-warn text-warn">stopped early</span>}</header>
      <Markdown text={m.content} />
      {m.meta.plan && <VisualPlanCard plan={m.meta.plan} canTrace={problemId !== undefined} onTrace={onTrace} />}
      {m.meta.complexity && <Complexity c={m.meta.complexity} />}
      {m.meta.alternative && <ReviewCompare mine={code} alternative={m.meta.alternative.code} problemId={problemId} language={language} />}
      {(m.meta.warnings ?? []).map((w, i) => <p key={i} role="note" className="mt-1 rounded border border-warn px-2 py-0.5 text-[12px] text-warn">⚠ {w.message}</p>)}
      {m.meta.error && <p className="mt-1 text-[11px] text-muted">The reply was interrupted: {m.meta.error}</p>}
      {!user && m.meta.outputTokens !== undefined && <p className="mt-0.5 text-[10px] text-muted">{m.meta.promptTokens} prompt tokens · {m.meta.outputTokens} generated{m.meta.totalMs ? ` · ${(m.meta.totalMs / 1000).toFixed(1)} s` : ''}</p>}
    </article>
  );
}

export function ConversationView({ messages, streaming, code, language, problemId, onTrace, empty }: { messages: ChatMessage[]; streaming: Streaming | null; code: string; language: string; problemId?: number; onTrace?: (i: number) => void; empty: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null); const stick = useRef(true); const [away, setAway] = useState(false);
  const toBottom = () => { const b = box.current; if (b) b.scrollTop = b.scrollHeight; };
  const follow = (on: boolean) => { stick.current = on; setAway(!on); };
  // Follow new text only while the reader is at the bottom. Scrolling up (wheel, touch, keys, scrollbar) releases the lock at once, so the stream never pulls the view back.
  // Only this box scrolls (no scrollIntoView, which would also drag the surrounding panel).
  useEffect(() => { if (stick.current) { const id = requestAnimationFrame(toBottom); return () => cancelAnimationFrame(id); } }, [messages, streaming?.text]);
  const onScroll = () => { const b = box.current!; const atEnd = b.scrollHeight - b.scrollTop - b.clientHeight < 24; if (atEnd !== stick.current) follow(atEnd); };
  const release = () => { if (stick.current) follow(false); };
  return (
    <div className="relative flex min-h-[16rem] flex-1 flex-col">
    <div ref={box} className="min-h-0 flex-1 space-y-1 overflow-y-auto" tabIndex={0} onScroll={onScroll} onWheel={(e) => { if (e.deltaY < 0) release(); }} onTouchMove={release} onKeyDown={(e) => { if (['ArrowUp', 'PageUp', 'Home'].includes(e.key)) release(); }} role="log" aria-live="polite" aria-label="Mentor conversation">
      {!messages.length && !streaming && empty}
      {messages.map((m) => <Message key={m.id} m={m} code={code} language={language} problemId={problemId} onTrace={onTrace} />)}
      {streaming && (
        <article className="p-2" aria-label="Mentor is replying" aria-busy="true">
          <header className="mb-0.5 text-[11px] text-muted"><strong className="text-fg">Mentor</strong> · {streaming.mode === 'visual' ? 'planning the visualization' : 'writing'}…</header>
          {streaming.text ? <div className="cursor-blink"><Markdown text={streaming.text} /></div> : <p className="cursor-blink text-muted">Waiting for the local model (the first reply loads it into memory and can take a while)</p>}
        </article>
      )}
    </div>
    {away && streaming && <button type="button" className="btn btn-primary absolute bottom-2 right-3 shadow" onClick={() => { follow(true); toBottom(); }}>↓ Latest</button>}
    </div>
  );
}
