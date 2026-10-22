import type { Snap, TraceEvent } from '../../shared/trace.ts';

export interface Frame { name: string; line: number; args: Record<string, Snap> }

/** Call stack as it was after event `idx` (derived purely from the recorded call/return events). */
export function callStackAt(events: TraceEvent[], idx: number): Frame[] {
  const stack: Frame[] = [];
  for (let i = 0; i <= idx && i < events.length; i++) {
    const e = events[i]!;
    if (e.k === 'call') stack.push({ name: e.name, line: e.line, args: e.vars });
    else if (e.k === 'ret' && i < idx) stack.pop(); // the return event itself still shows the frame being left
  }
  return stack;
}

const same = (a: Snap | undefined, b: Snap | undefined): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Names of variables whose value differs from the previous event shown in the same frame. */
export function changedVars(events: TraceEvent[], idx: number): Set<string> {
  const cur = events[idx];
  if (!cur) return new Set();
  let prev: TraceEvent | undefined;
  for (let i = idx - 1; i >= 0; i--) { const e = events[i]!; if (e.depth === cur.depth || (e.k === 'call' && e.depth === cur.depth)) { prev = e; break; } }
  const out = new Set<string>();
  for (const [k, v] of Object.entries(cur.vars)) if (!prev || !(k in prev.vars) || !same(prev.vars[k], v)) out.add(k);
  return out;
}

export const isInt = (v: Snap | undefined): v is number => typeof v === 'number' && Number.isInteger(v);

/** Integer variables whose value is a valid index into the array: shown as markers under the cells. */
export function markersFor(vars: Record<string, Snap>, arrayName: string, length: number): Map<number, string[]> {
  const m = new Map<number, string[]>();
  for (const [k, v] of Object.entries(vars)) {
    if (k === arrayName || !isInt(v) || v < 0 || v >= length) continue;
    (m.get(v) ?? m.set(v, []).get(v)!).push(k);
  }
  return m;
}

export const isArr = (s: Snap): s is Snap[] => Array.isArray(s);
export const isTag = (s: Snap, tag: string): boolean => typeof s === 'object' && s !== null && !Array.isArray(s) && (s as { $?: string }).$ === tag;
