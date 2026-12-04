import { useCallback, useEffect, useRef, useState } from 'react';
import type { AiStatus, ChatMessage, Conversation, MessageMeta, Scope } from '../../../../shared/ai.ts';
import { ai, streamChat, type TurnBody } from '../lib/ai-api.ts';

/** Runtime status of the local model, refreshed on demand (the UI never assumes availability). */
export function useAiStatus(): { status: AiStatus | null; error: string; refresh: () => Promise<void> } {
  const [status, setStatus] = useState<AiStatus | null>(null); const [error, setError] = useState('');
  const refresh = useCallback(async () => { try { setStatus(await ai.status()); setError(''); } catch (e) { setError((e as Error).message); } }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  return { status, error, refresh };
}

export interface ChatError { code: string; message: string }
export interface Streaming { text: string; mode: string; startedAt: number }

/** Conversation state for one scope (a problem, or a concept topic): history, streaming, cancel, clear, switch. */
export function useMentorChat(scope: Scope, problemId?: number, topic = '') {
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState<Streaming | null>(null);
  const [error, setError] = useState<ChatError | null>(null);
  const [context, setContext] = useState<MessageMeta['context'] | null>(null);
  const abort = useRef<AbortController | null>(null);
  const convRef = useRef<Conversation | null>(null); convRef.current = conversation;

  const load = useCallback(async () => {
    try { const r = await ai.current(scope, problemId, topic); setConversation(r.conversation); setMessages(r.messages); setError(null); setContext(null); }
    catch (e) { setError({ code: 'load', message: (e as Error).message }); }
  }, [scope, problemId, topic]);
  useEffect(() => { abort.current?.abort(); setStreaming(null); void load(); return () => abort.current?.abort(); }, [load]);

  const send = useCallback(async (body: Omit<TurnBody, 'scope' | 'problemId' | 'topic' | 'conversationId'>): Promise<boolean> => {
    if (abort.current && streaming) return false;
    const ac = new AbortController(); abort.current = ac; setError(null);
    setStreaming({ text: '', mode: body.mode, startedAt: Date.now() });
    let ok = false;
    try {
      await streamChat({ ...body, scope, problemId, topic, conversationId: convRef.current?.id }, (ev) => {
        if (ev.t === 'start') { setConversation(ev.conversation); setContext(ev.context); setMessages((m) => (m.some((x) => x.id === ev.userMessage.id) ? m : [...m, ev.userMessage])); }
        else if (ev.t === 'delta') setStreaming((s) => (s ? { ...s, text: s.text + ev.text } : s));
        else if (ev.t === 'done') { ok = true; setMessages((m) => [...m, ev.message]); setStreaming(null); }
        else if (ev.t === 'error') setError({ code: ev.code, message: ev.message });
      }, ac.signal);
    } catch (e) { setError({ code: (e as { code?: string }).code ?? 'error', message: (e as Error).message }); }
    finally {
      setStreaming(null); abort.current = null;
      if (!ok) void ai.current(scope, problemId, topic).then((r) => { if (r.conversation.id === convRef.current?.id || !convRef.current) setMessages(r.messages); }).catch(() => {}); // pick up a saved partial reply
    }
    return ok;
  }, [scope, problemId, topic, streaming]);

  const cancel = useCallback(() => { abort.current?.abort(); }, []);
  const clear = useCallback(async () => { if (!conversation) return; await ai.clear(conversation.id); setMessages([]); setContext(null); }, [conversation]);
  const fresh = useCallback(async () => { const r = await ai.newConversation(scope, problemId, topic); setConversation(r.conversation); setMessages([]); setContext(null); setError(null); }, [scope, problemId, topic]);
  const open = useCallback(async (id: number) => { const r = await ai.conversation(id); setConversation(r.conversation); setMessages(r.messages); setError(null); setContext(null); }, []);
  const remove = useCallback(async () => { if (!conversation) return; await ai.remove(conversation.id); await load(); }, [conversation, load]);
  return { conversation, messages, streaming, error, setError, context, send, cancel, clear, fresh, open, remove, reload: load };
}
