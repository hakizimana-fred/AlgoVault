import type { ProblemContent } from '../../shared/types.ts';

// Python starters are derived from the TypeScript starter + spec of each problem, so the catalog stays single-sourced.

const KEYWORDS = new Set(['False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield']);

const LIST_NODE = `# ListNode is provided:
# class ListNode:
#     def __init__(self, val=0, next=None):
#         self.val = val
#         self.next = next
`;
const TREE_NODE = `# TreeNode is provided:
# class TreeNode:
#     def __init__(self, val=0, left=None, right=None):
#         self.val = val
#         self.left = left
#         self.right = right
`;
const GRAPH_NODE = `# Node is provided:
# class Node:
#     def __init__(self, val=0, neighbors=None):
#         self.val = val
#         self.neighbors = neighbors if neighbors is not None else []
`;
const RANDOM_NODE = `# Node is provided:
# class Node:
#     def __init__(self, x=0, next=None, random=None):
#         self.val = x
#         self.next = next
#         self.random = random
`;

/** Splits on `sep` at bracket depth 0. */
function splitTop(s: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if ('<([{'.includes(ch)) depth++;
    else if ('>)]}'.includes(ch) && !(ch === '>' && s[i - 1] === '=')) depth--;
    if (ch === sep && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

interface TypeCtx { float: boolean; used: Set<string> }

/** TypeScript type text -> Python annotation (builtin generics; Optional/Callable come from `typing`). */
export function pyType(ts: string, ctx: TypeCtx): string {
  const t = ts.trim();
  const arrow = /^\((.*)\)\s*=>\s*(.+)$/s.exec(t);
  if (arrow) {
    ctx.used.add('Callable');
    const ps = splitTop(arrow[1]!, ',').map((p) => pyType(p.slice(p.indexOf(':') + 1), ctx));
    return `Callable[[${ps.join(', ')}], ${pyType(arrow[2]!, ctx)}]`;
  }
  const parts = splitTop(t, '|');
  if (parts.length > 1) {
    const rest = parts.filter((p) => p !== 'null' && p !== 'undefined');
    if (rest.length > 1) ctx.used.add('Union');
    const inner = rest.length === 1 ? pyType(rest[0]!, ctx) : `Union[${rest.map((p) => pyType(p, ctx)).join(', ')}]`;
    if (rest.length === parts.length) return inner;
    ctx.used.add('Optional');
    return `Optional[${inner}]`;
  }
  if (t.endsWith('[]')) return `list[${pyType(t.slice(0, -2), ctx)}]`;
  const gen = /^Array<(.+)>$/s.exec(t);
  if (gen) return `list[${pyType(gen[1]!, ctx)}]`;
  if (t.startsWith('(') && t.endsWith(')')) return pyType(t.slice(1, -1), ctx);
  switch (t) {
    case 'number': return ctx.float ? 'float' : 'int';
    case 'string': return 'str';
    case 'boolean': return 'bool';
    case 'void': return 'None';
    case 'null': return 'None';
    default: return t;
  }
}

const safeName = (n: string): string => (KEYWORDS.has(n) ? `${n}_` : n);

function hasFraction(v: unknown): boolean {
  if (typeof v === 'number') return !Number.isInteger(v);
  if (Array.isArray(v)) return v.some(hasFraction);
  return false;
}

interface Sig { name: string; params: { name: string; type: string }[]; ret?: string }

function parseParams(s: string): { name: string; type: string }[] {
  return splitTop(s, ',').map((p) => {
    const i = p.indexOf(':');
    return { name: p.slice(0, i).trim().replace(/\?$/, ''), type: p.slice(i + 1).trim() };
  });
}

export function pythonStarter(c: Pick<ProblemContent, 'starter' | 'spec' | 'tests'>): string {
  const { spec, starter } = c;
  const used = new Set<string>();

  // `number` is `float` only where the suite really feeds fractions through that position.
  const paramFloat = spec.params.map((_, k) => c.tests.some((t) => spec.kind === 'function' && Array.isArray(t.input) && hasFraction((t.input as unknown[])[k])));
  const retFloat = spec.compare === 'float' || c.tests.some((t) => hasFraction(t.expected));

  const notes: string[] = [];
  if (/ListNode/.test(starter)) notes.push(LIST_NODE);
  if (/TreeNode/.test(starter)) notes.push(TREE_NODE);
  if (/class Node \{[^}]*neighbors/s.test(starter)) notes.push(GRAPH_NODE);
  else if (/class Node \{[^}]*random/s.test(starter)) notes.push(RANDOM_NODE);

  let body = '';
  if (spec.kind === 'design') {
    const sigs: Sig[] = [];
    for (const m of starter.matchAll(/^ {2}(constructor|\w+)\((.*)\)(?:: (.+?))? \{$/gm)) sigs.push({ name: m[1]!, params: parseParams(m[2]!), ret: m[3] });
    body += `class ${spec.fn}:\n`;
    sigs.forEach((s, i) => {
      const ctx: TypeCtx = { float: false, used };
      const ps = ['self', ...s.params.map((p) => `${safeName(p.name)}: ${pyType(p.type, ctx)}`)].join(', ');
      if (i) body += '\n';
      body += s.name === 'constructor' ? `    def __init__(${ps}):\n        pass\n` : `    def ${s.name}(${ps}) -> ${pyType(s.ret ?? 'void', ctx)}:\n        pass\n`;
    });
  } else {
    const fns: Sig[] = [];
    for (const m of starter.matchAll(/^function (\w+)\((.*)\): (.+) \{$/gm)) fns.push({ name: m[1]!, params: parseParams(m[2]!), ret: m[3] });
    fns.forEach((s, i) => {
      const main = s.name === spec.fn;
      const ps = s.params.map((p, k) => `${safeName(p.name)}: ${pyType(p.type, { float: main && !!paramFloat[k], used })}`).join(', ');
      if (i) body += '\n\n';
      body += `def ${s.name}(${ps}) -> ${pyType(s.ret ?? 'void', { float: main && retFloat, used })}:\n    pass\n`;
    });
  }

  const typing = [...used].sort();
  const header = typing.length ? `from typing import ${typing.join(', ')}\n\n` : '';
  const prelude = notes.length ? `${notes.join('\n')}\n` : '';
  return `${header}${prelude}${body}`;
}
