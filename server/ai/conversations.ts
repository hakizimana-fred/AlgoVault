// Conversation persistence (SQLite). Stores what the learner typed and what the mentor answered, plus small metadata.
// It never stores the assembled prompt or the context block (which would duplicate code, notes and learning history).
import type { DatabaseSync } from 'node:sqlite';
import type { ChatMessage, Conversation, MentorMode, MessageMeta, Scope } from '../../shared/ai.ts';
import { HttpError } from '../core/progress.ts';

const now = () => new Date().toISOString();
const conv = (r: Record<string, unknown>): Conversation => ({ id: Number(r.id), scope: String(r.scope) as Scope, problemId: r.problem_id === null ? null : Number(r.problem_id), topic: String(r.topic), title: String(r.title), createdAt: String(r.created_at), updatedAt: String(r.updated_at), messageCount: r.n === undefined ? undefined : Number(r.n) });
const msg = (r: Record<string, unknown>): ChatMessage => ({ id: Number(r.id), role: String(r.role) as 'user' | 'assistant', mode: String(r.mode) as MentorMode, content: String(r.content), meta: JSON.parse(String(r.meta_json)) as MessageMeta, createdAt: String(r.created_at) });

export function createConversation(db: DatabaseSync, scope: Scope, problemId: number | null, topic = '', title = 'New conversation'): Conversation {
  const t = now();
  const r = db.prepare('INSERT INTO ai_conversations(scope, problem_id, topic, title, created_at, updated_at) VALUES(?,?,?,?,?,?)').run(scope, problemId, topic.slice(0, 80), title.slice(0, 80), t, t);
  return getConversation(db, Number(r.lastInsertRowid))!;
}
export function getConversation(db: DatabaseSync, id: number): Conversation | undefined {
  const r = db.prepare('SELECT c.*, (SELECT COUNT(*) FROM ai_messages WHERE conversation_id = c.id) AS n FROM ai_conversations c WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return r ? conv(r) : undefined;
}
export function listConversations(db: DatabaseSync, f: { problemId?: number; scope?: Scope }): Conversation[] {
  const where: string[] = []; const args: (string | number)[] = [];
  if (f.problemId !== undefined) { where.push('c.problem_id = ?'); args.push(f.problemId); }
  if (f.scope) { where.push('c.scope = ?'); args.push(f.scope); }
  return (db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM ai_messages WHERE conversation_id = c.id) AS n FROM ai_conversations c ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY c.updated_at DESC, c.id DESC LIMIT 100`).all(...args) as Record<string, unknown>[]).map(conv);
}
/** The learner's current conversation for a problem/topic, created on first use. */
export function currentConversation(db: DatabaseSync, scope: Scope, problemId: number | null, topic = ''): Conversation {
  const r = db.prepare('SELECT id FROM ai_conversations WHERE scope = ? AND problem_id IS ? AND topic = ? ORDER BY updated_at DESC, id DESC LIMIT 1').get(scope, problemId, topic.slice(0, 80)) as { id: number } | undefined;
  return r ? getConversation(db, r.id)! : createConversation(db, scope, problemId, topic);
}
export function messages(db: DatabaseSync, conversationId: number): ChatMessage[] {
  return (db.prepare('SELECT * FROM ai_messages WHERE conversation_id = ? ORDER BY id').all(conversationId) as Record<string, unknown>[]).map(msg);
}
export function addMessage(db: DatabaseSync, conversationId: number, role: 'user' | 'assistant', mode: MentorMode, content: string, meta: MessageMeta = {}): ChatMessage {
  const t = now();
  const r = db.prepare('INSERT INTO ai_messages(conversation_id, role, mode, content, meta_json, created_at) VALUES(?,?,?,?,?,?)').run(conversationId, role, mode, content, JSON.stringify(meta), t);
  db.prepare('UPDATE ai_conversations SET updated_at = ? WHERE id = ?').run(t, conversationId);
  if (role === 'user') { // title the conversation after its first question
    const c = getConversation(db, conversationId);
    if (c && c.title === 'New conversation') db.prepare('UPDATE ai_conversations SET title = ? WHERE id = ?').run(content.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Conversation', conversationId);
  }
  return msg(db.prepare('SELECT * FROM ai_messages WHERE id = ?').get(Number(r.lastInsertRowid)) as Record<string, unknown>);
}
export function updateMessage(db: DatabaseSync, id: number, content: string, meta: MessageMeta): void {
  db.prepare('UPDATE ai_messages SET content = ?, meta_json = ? WHERE id = ?').run(content, JSON.stringify(meta), id);
}
export function clearConversation(db: DatabaseSync, id: number): void { db.prepare('DELETE FROM ai_messages WHERE conversation_id = ?').run(id); }
export function deleteConversation(db: DatabaseSync, id: number): void { clearConversation(db, id); db.prepare('DELETE FROM ai_conversations WHERE id = ?').run(id); }
export function deleteAll(db: DatabaseSync, f: { problemId?: number } = {}): number {
  const ids = (db.prepare(`SELECT id FROM ai_conversations ${f.problemId !== undefined ? 'WHERE problem_id = ?' : ''}`).all(...(f.problemId !== undefined ? [f.problemId] : [])) as { id: number }[]).map((r) => r.id);
  for (const id of ids) deleteConversation(db, id);
  return ids.length;
}

export function exportMarkdown(db: DatabaseSync, id: number): string {
  const c = getConversation(db, id); if (!c) throw new HttpError(404, 'No such conversation');
  const out = [`# ${c.title}`, '', `Exported from AlgoVault Mentor · ${c.scope}${c.problemId ? ` · problem ${c.problemId}` : ''}${c.topic ? ` · ${c.topic}` : ''} · ${now()}`, ''];
  for (const m of messages(db, id)) {
    out.push(`## ${m.role === 'user' ? 'You' : `Mentor${m.meta.model ? ` (${m.meta.model})` : ''}`} · ${m.mode}${m.meta.hintLevel ? ` level ${m.meta.hintLevel}` : ''}`, '', m.content, '');
    for (const w of m.meta.warnings ?? []) out.push(`> Note: ${w.message}`, '');
  }
  return out.join('\n');
}

/** Trims history to a character budget, newest first. Older assistant replies are shortened before anything is dropped. */
export function fitHistory(msgs: { role: 'user' | 'assistant'; content: string }[], budgetChars: number): { kept: { role: 'user' | 'assistant'; content: string }[]; dropped: number } {
  const kept: { role: 'user' | 'assistant'; content: string }[] = []; let used = 0;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i]!; const age = msgs.length - 1 - i;
    const cap = age < 2 ? 3000 : 700;
    const content = m.content.length > cap ? `${m.content.slice(0, cap)}…` : m.content;
    if (used + content.length > budgetChars) return { kept, dropped: i + 1 };
    used += content.length; kept.unshift({ role: m.role, content });
  }
  return { kept, dropped: 0 };
}
