import type { Snap, TraceEvent } from './trace.ts';

export interface CallNode {
  id: number; name: string; args: Record<string, Snap>; label: string; parent: number | null; children: number[]; depth: number;
  /** event indices: when the call started and when it returned (-1 while unfinished or if the trace was cut) */
  start: number; end: number; ret: Snap | undefined; returned: boolean;
  /** a leaf: no further recursive calls were made (a base case, or a call that ended without recursing) */
  base: boolean;
  /** an earlier call had the same function and arguments: the work is repeated */
  repeat: boolean;
}
export interface CallTree { nodes: CallNode[]; roots: number[]; totalCalls: number; distinctCalls: number; repeatedCalls: number; maxDepth: number }

export const snapKey = (v: unknown): string => JSON.stringify(v);
export function snapText(v: Snap | undefined): string {
  if (v === undefined) return '…';
  if (v === null) return 'null';
  if (typeof v === 'string') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(snapText).join(', ')}]`;
  if (typeof v === 'object') { const o = v as { $: string; f?: Record<string, Snap>; entries?: [Snap, Snap][]; items?: Snap[] }; if (o.$ === 'undefined') return 'undefined'; if (o.$ === 'Map') return `Map(${o.entries!.length})`; if (o.$ === 'Set') return `Set(${o.items!.length})`; if (o.$ === 'obj') return o.f && 'val' in o.f ? `Node(${snapText(o.f.val)})` : '{…}'; return o.$; }
  return String(v);
}

/** Builds the call tree of the FIRST function that appears in the trace (the one the learner is studying). */
export function buildCallTree(events: TraceEvent[], fn?: string): CallTree {
  const nodes: CallNode[] = []; const stack: number[] = []; const roots: number[] = [];
  const target = fn ?? events.find((e) => e.k === 'call')?.name;
  const seen = new Set<string>(); let repeated = 0;
  events.forEach((e, idx) => {
    if (e.k === 'call' && e.name === target) {
      const id = nodes.length; const parent = stack.length ? stack[stack.length - 1]! : null;
      const label = `${e.name}(${Object.values(e.vars).map(snapText).join(', ')})`;
      const key = `${e.name}|${snapKey(e.vars)}`; const repeat = seen.has(key); seen.add(key); if (repeat) repeated++;
      nodes.push({ id, name: e.name, args: e.vars, label, parent, children: [], depth: stack.length, start: idx, end: -1, ret: undefined, returned: false, base: true, repeat });
      if (parent === null) roots.push(id); else { nodes[parent]!.children.push(id); nodes[parent]!.base = false; }
      stack.push(id);
    } else if (e.k === 'ret' && stack.length && e.depth >= 1) {
      // a return event belongs to the innermost open call of the target function when depths line up
      const top = nodes[stack[stack.length - 1]!]!;
      const callDepthEvent = events[top.start]!;
      if (callDepthEvent.depth === e.depth) { top.end = idx; top.ret = e.value; top.returned = true; stack.pop(); }
    }
  });
  return { nodes, roots, totalCalls: nodes.length, distinctCalls: nodes.length - repeated, repeatedCalls: repeated, maxDepth: Math.max(-1, ...nodes.map((n) => n.depth)) + 1 };
}

/** The open calls (the call stack of the studied function) as of event index `idx`. */
export function stackAt(tree: CallTree, idx: number): number[] { return tree.nodes.filter((n) => n.start <= idx && (n.end < 0 || n.end > idx)).map((n) => n.id); }
