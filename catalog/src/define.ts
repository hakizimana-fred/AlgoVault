import type { Comparator, InputAdapter, OutputAdapter, ParamSpec, ProblemSpec } from '../../shared/types.ts';

export interface Case {
  in: unknown;
  /** Optional independently known expected value; the generator cross-checks the reference against it. */
  out?: unknown;
  name?: string;
}

export interface Def {
  id: number;
  /** Short independently authored description (NOT the official statement). */
  summary: string;
  hints: string[];
  constraints?: string[];
  /** function signature, e.g. "twoSum(nums: number[], target: number): number[]" */
  sig?: string;
  /** design problems: class name + method signatures */
  design?: { cls: string; ctor?: string; methods: string[] };
  ctorAdapters?: (InputAdapter | undefined)[];
  /** serialize/deserialize pair (problem 297) */
  codec?: { sigs: [string, string] };
  inAdapters?: (InputAdapter | undefined)[];
  outAdapter?: OutputAdapter;
  compare?: Comparator;
  checker?: string;
  inplace?: number;
  prefixOfReturn?: boolean;
  epsilon?: number;
  /** text placed above the function in the starter (helper class definitions, notes) */
  prefix?: string;
  cases: Case[];
  /** Reference solution: a self-contained function/class named like the entry point. Never shown in the UI. */
  ref: Function | Function[];
}

export const T = (args: unknown[], out?: unknown, name?: string): Case => (out === undefined ? { in: args, name } : { in: args, out, name });
/** design-problem case: ops/args follow the usual [ctorArgs, methodArgs...] convention. */
export const D = (ops: string[], args: unknown[][], out?: unknown[], name?: string): Case => ({ in: { ops, args }, out, name });

export function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if ('<([{'.includes(ch)) depth++;
    if ('>)]}'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export function parseSig(sig: string): { fn: string; params: ParamSpec[]; ret: string } {
  const m = /^(\w+)\((.*)\):\s*(.+)$/s.exec(sig.trim());
  if (!m) throw new Error(`Bad signature: ${sig}`);
  const params = splitTop(m[2]!).map((p) => {
    const i = p.indexOf(':');
    return { name: p.slice(0, i).trim(), type: p.slice(i + 1).trim() };
  });
  return { fn: m[1]!, params, ret: m[3]!.trim() };
}

export const NODE_CLASS_GRAPH = `class Node {
  val: number;
  neighbors: Node[];
  constructor(val?: number, neighbors?: Node[]) {
    this.val = val === undefined ? 0 : val;
    this.neighbors = neighbors === undefined ? [] : neighbors;
  }
}
`;
export const NODE_CLASS_RANDOM = `class Node {
  val: number;
  next: Node | null;
  random: Node | null;
  constructor(val?: number, next?: Node | null, random?: Node | null) {
    this.val = val === undefined ? 0 : val;
    this.next = next === undefined ? null : next;
    this.random = random === undefined ? null : random;
  }
}
`;

export function buildSpec(d: Def): ProblemSpec {
  if (d.design) {
    return { kind: 'design', fn: d.design.cls, params: [], returns: { type: 'void' }, compare: 'exact', ...(d.ctorAdapters ? { ctorAdapters: d.ctorAdapters } : {}) };
  }
  if (d.codec) {
    const a = parseSig(d.codec.sigs[0]), b = parseSig(d.codec.sigs[1]);
    return { kind: 'codec', fn: a.fn, fn2: b.fn, params: [{ ...a.params[0]!, adapter: 'tree' }], returns: { type: b.ret, adapter: 'tree' }, compare: 'exact' };
  }
  const { fn, params, ret } = parseSig(d.sig!);
  params.forEach((p, i) => { const a = d.inAdapters?.[i]; if (a) p.adapter = a; });
  return {
    kind: 'function', fn, params, returns: { type: ret, ...(d.outAdapter ? { adapter: d.outAdapter } : {}) },
    compare: d.compare ?? 'exact',
    ...(d.checker ? { checker: d.checker } : {}), ...(d.inplace !== undefined ? { inplace: d.inplace } : {}),
    ...(d.prefixOfReturn ? { prefixOfReturn: true } : {}), ...(d.epsilon ? { epsilon: d.epsilon } : {}),
  };
}

const HELPERS = {
  list: '// ListNode is provided: class ListNode { val: number; next: ListNode | null; constructor(val?: number, next?: ListNode | null) }\n',
  tree: '// TreeNode is provided: class TreeNode { val: number; left: TreeNode | null; right: TreeNode | null; constructor(val?: number, left?: TreeNode | null, right?: TreeNode | null) }\n',
};

export function buildStarter(d: Def): string {
  let out = '';
  const all = JSON.stringify([d.sig, d.design, d.codec]);
  if (!d.prefix) {
    if (/ListNode/.test(all)) out += HELPERS.list;
    if (/TreeNode/.test(all)) out += HELPERS.tree;
  } else out += d.prefix.endsWith('\n') ? d.prefix : d.prefix + '\n';
  if (out) out += '\n';
  if (d.design) {
    const { cls, ctor, methods } = d.design;
    out += `class ${cls} {\n  ${ctor ?? 'constructor()'} {\n    \n  }\n`;
    for (const m of methods) {
      const { fn, params, ret } = parseSig(m);
      out += `\n  ${fn}(${params.map((p) => `${p.name}: ${p.type}`).join(', ')}): ${ret} {\n    \n  }\n`;
    }
    return out + '}\n';
  }
  if (d.codec) {
    for (const sg of d.codec.sigs) { const q = parseSig(sg); out += `function ${q.fn}(${q.params.map((p) => `${p.name}: ${p.type}`).join(', ')}): ${q.ret} {\n  \n}\n\n`; }
    return out.trimEnd() + '\n';
  }
  const { fn, params, ret } = parseSig(d.sig!);
  return out + `function ${fn}(${params.map((p) => `${p.name}: ${p.type}`).join(', ')}): ${ret} {\n  \n}\n`;
}

// ---- deterministic data helpers for building stress cases ----
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const randInts = (seed: number, n: number, lo: number, hi: number): number[] => { const r = rng(seed); return Array.from({ length: n }, () => lo + Math.floor(r() * (hi - lo + 1))); };
export const randStr = (seed: number, n: number, alphabet = 'abcdefghijklmnopqrstuvwxyz'): string => { const r = rng(seed); let s = ''; for (let i = 0; i < n; i++) s += alphabet[Math.floor(r() * alphabet.length)]; return s; };

// ---- random tree builders (level-order arrays, LeetCode style) ----
function levelOrder(root: { v: number; l: any; r: any } | null): (number | null)[] {
  if (!root) return [];
  const out: (number | null)[] = []; const q: any[] = [root];
  for (let h = 0; h < q.length; h++) { const n = q[h]; if (!n) { out.push(null); continue; } out.push(n.v); q.push(n.l, n.r); }
  while (out.length && out[out.length - 1] === null) out.pop();
  return out;
}
/** Random binary tree with n nodes (shape random, values random in [lo, hi]). */
export function randTree(seed: number, n: number, lo = -50, hi = 50): (number | null)[] {
  const r = rng(seed); if (n === 0) return [];
  const root = { v: lo + Math.floor(r() * (hi - lo + 1)), l: null as any, r: null as any }; const open: any[] = [root];
  for (let i = 1; i < n; i++) {
    const k = Math.floor(r() * open.length); const p = open[k]; const side = p.l === null && (p.r !== null || r() < 0.5) ? 'l' : p.r === null ? 'r' : 'l';
    const node = { v: lo + Math.floor(r() * (hi - lo + 1)), l: null, r: null };
    p[side] = node; open.push(node); if (p.l !== null && p.r !== null) open.splice(k, 1);
  }
  return levelOrder(root);
}
/** Random BST with n distinct values. */
export function randBst(seed: number, n: number): (number | null)[] {
  const r = rng(seed); const vals = new Set<number>(); while (vals.size < n) vals.add(Math.floor(r() * n * 10)); let root: any = null;
  for (const v of vals) { if (!root) { root = { v, l: null, r: null }; continue; } let c = root; for (;;) { const s = v < c.v ? 'l' : 'r'; if (!c[s]) { c[s] = { v, l: null, r: null }; break; } c = c[s]; } }
  return levelOrder(root);
}

export function randGrid(seed: number, rows: number, cols: number, p: number, vals: [unknown, unknown] = [1, 0]): unknown[][] {
  const r = rng(seed); return Array.from({ length: rows }, () => Array.from({ length: cols }, () => (r() < p ? vals[0] : vals[1])));
}
