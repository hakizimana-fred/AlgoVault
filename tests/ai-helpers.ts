import { fitHistory } from '../server/ai/conversations.ts';

export function conversationsFit(): { kept: number; dropped: number } {
  const msgs = Array.from({ length: 10 }, (_, i) => ({ role: (i % 2 ? 'assistant' : 'user') as 'user' | 'assistant', content: 'm'.repeat(100) }));
  const r = fitHistory(msgs, 350); return { kept: r.kept.length, dropped: r.dropped };
}
