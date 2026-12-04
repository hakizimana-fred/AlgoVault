// Validation and deterministic execution of AI-proposed visualization plans.
// The model only *proposes* a plan (JSON). This module checks it against a closed schema and, for data-structure plans, runs it on
// AlgoVault's own teaching implementations, so what the learner sees is produced by deterministic code, never by model text.
import { BSTLab, DSULab, GraphLab, HashMapLab, HeapLab, LinkedListLab, QueueLab, StackLab, TrieLab, type OpResult } from './ds.ts';
import { PLAN_DP, PLAN_STRUCTURES, type VisualPlan } from './ai.ts';

type ArgKind = 'n' | 's';
const OPS: Record<(typeof PLAN_STRUCTURES)[number], Record<string, ArgKind[]>> = {
  hashmap: { put: ['s', 's'], get: ['s'], delete: ['s'] },
  stack: { push: ['n'], pop: [], peek: [] },
  queue: { enqueue: ['n'], dequeue: [], peek: [] },
  heap: { insert: ['n'], extract: [], peek: [] },
  bst: { insert: ['n'], search: ['n'], delete: ['n'], traverse: ['s'] },
  trie: { insert: ['s'], search: ['s'], startsWith: ['s'] },
  graph: { addVertex: ['s'], addEdge: ['s', 's'], bfs: ['s'], dfs: ['s'] },
  linkedlist: { insertHead: ['n'], insertTail: ['n'], insertAt: ['n', 'n'], delete: ['n'], reverse: [], detectCycle: [] },
  dsu: { find: ['n'], union: ['n', 'n'], connected: ['n', 'n'] },
};
export const MAX_PLAN_OPS = 16;
const text = (v: unknown, max: number): string => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

export type PlanCheck = { ok: true; plan: VisualPlan } | { ok: false; error: string };

export function validatePlan(raw: unknown, ctx: { testCount: number }): PlanCheck {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'The plan is not a JSON object.' };
  const r = raw as Record<string, unknown>;
  const narration = Array.isArray(r.narration) ? r.narration.slice(0, 8).map((x) => text(x, 300)).filter(Boolean) : [];
  if (r.kind === 'trace') {
    const i = Number(r.testIndex);
    if (!Number.isInteger(i) || i < 0 || i >= ctx.testCount) return { ok: false, error: `testIndex must be an integer from 0 to ${Math.max(0, ctx.testCount - 1)}.` };
    return { ok: true, plan: { kind: 'trace', testIndex: i, narration } };
  }
  if (r.kind === 'dp') {
    if (!(PLAN_DP as readonly string[]).includes(String(r.problem))) return { ok: false, error: `dp problem must be one of ${PLAN_DP.join(', ')}.` };
    return { ok: true, plan: { kind: 'dp', problem: r.problem as (typeof PLAN_DP)[number], narration } };
  }
  if (r.kind === 'ds') {
    const s = String(r.structure) as (typeof PLAN_STRUCTURES)[number];
    if (!(PLAN_STRUCTURES as readonly string[]).includes(s)) return { ok: false, error: `structure must be one of ${PLAN_STRUCTURES.join(', ')}.` };
    if (!Array.isArray(r.ops) || r.ops.length === 0 || r.ops.length > MAX_PLAN_OPS) return { ok: false, error: `ops must hold 1 to ${MAX_PLAN_OPS} operations.` };
    const ops: { op: string; args: (string | number)[] }[] = [];
    for (const o of r.ops) {
      const op = text((o as { op?: unknown })?.op, 24); const spec = OPS[s][op];
      if (!spec) return { ok: false, error: `Operation "${op}" is not available for ${s}. Allowed: ${Object.keys(OPS[s]).join(', ')}.` };
      const args = Array.isArray((o as { args?: unknown }).args) ? ((o as { args: unknown[] }).args) : [];
      if (args.length !== spec.length) return { ok: false, error: `${op} takes ${spec.length} argument(s).` };
      const clean: (string | number)[] = [];
      for (let k = 0; k < spec.length; k++) {
        const a = args[k];
        if (spec[k] === 'n') { const n = Number(a); if (typeof a === 'boolean' || a === null || a === '' || !Number.isInteger(n) || Math.abs(n) > 1_000_000) return { ok: false, error: `${op}: argument ${k + 1} must be an integer.` }; clean.push(n); }
        else { const t = text(a, 24); if (!t) return { ok: false, error: `${op}: argument ${k + 1} must be a short non-empty string.` }; clean.push(t); }
      }
      if (s === 'dsu' && clean.some((v) => (v as number) < 0 || (v as number) > 7)) return { ok: false, error: 'dsu elements are the integers 0 to 7.' };
      ops.push({ op, args: clean });
    }
    const plan: VisualPlan = { kind: 'ds', structure: s, ops, narration };
    const run = executeDsPlan(plan);
    const bad = run.find((x) => !x.ok);
    if (bad) return { ok: false, error: `Step "${bad.op}(${bad.args.join(', ')})" fails when actually executed (${bad.message}), so the plan was rejected.` };
    return { ok: true, plan };
  }
  return { ok: false, error: 'kind must be "trace", "dp" or "ds".' };
}

export interface PlanStep { op: string; args: (string | number)[]; ok: boolean; message: string; steps: string[] }
/** Runs a validated data-structure plan on the teaching implementations. Output is entirely deterministic. */
export function executeDsPlan(plan: Extract<VisualPlan, { kind: 'ds' }>): PlanStep[] {
  const out: PlanStep[] = [];
  const inst: Record<string, unknown> = { hashmap: new HashMapLab(), stack: new StackLab(), queue: new QueueLab(), heap: new HeapLab('min'), bst: new BSTLab([]), trie: new TrieLab(), graph: new GraphLab(), linkedlist: new LinkedListLab([]), dsu: new DSULab(8) };
  const target = inst[plan.structure] as Record<string, (...a: unknown[]) => OpResult | number[]>;
  for (const { op, args } of plan.ops) {
    try {
      if (plan.structure === 'bst' && op === 'traverse') {
        const kind = (['inorder', 'preorder', 'postorder', 'level'] as const).find((k) => k === args[0]);
        if (!kind) { out.push({ op, args, ok: false, message: 'traversal must be inorder, preorder, postorder or level', steps: [] }); continue; }
        const order = (target.traverse as unknown as (k: string) => number[])(kind);
        out.push({ op, args, ok: true, message: `${kind} traversal: ${order.join(', ') || '(empty)'}`, steps: [] }); continue;
      }
      if (plan.structure === 'dsu' && op === 'find') { const steps: string[] = []; const root = (target.find as unknown as (x: number, s: string[]) => number)(Number(args[0]), steps); out.push({ op, args, ok: true, message: `find(${args[0]}) = ${root}`, steps }); continue; }
      const r = target[op]!(...args) as OpResult;
      out.push({ op, args, ok: r.ok, message: r.message, steps: r.steps });
    } catch (e) { out.push({ op, args, ok: false, message: (e as Error).message, steps: [] }); }
  }
  return out;
}
