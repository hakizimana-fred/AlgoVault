import ts from 'typescript';
import { normalizeBigO } from '../../shared/complexity.ts';
import type { ComplexityCheck } from '../../shared/ai.ts';

/**
 * Heuristic static complexity estimate from the learner's AST, used to cross-check what a model claims.
 * It is deliberately conservative about what it asserts: it counts loop nesting, recognizes a few shapes (halving loops,
 * amortized two-pointer inner loops, divide-and-conquer, memoized and tree recursion) and reports every assumption.
 * It can be wrong (it cannot see data-dependent bounds), so a disagreement is shown as "worth checking", never as a verdict.
 */
export interface StaticComplexity { time: string; space: string; confidence: 'low' | 'medium'; reasons: string[]; assumptions: string[] }

interface Cost { poly: number; log: number; exp: boolean }
const ONE: Cost = { poly: 0, log: 0, exp: false };
const LIN: Cost = { poly: 1, log: 0, exp: false };
const LOG: Cost = { poly: 0, log: 1, exp: false };
const mul = (a: Cost, b: Cost): Cost => ({ poly: a.poly + b.poly, log: a.log + b.log, exp: a.exp || b.exp });
const rank = (c: Cost): number => (c.exp ? 1e6 : c.poly * 100 + c.log);
const max = (a: Cost, b: Cost): Cost => (rank(a) >= rank(b) ? a : b);
export function costString(c: Cost): string {
  if (c.exp) return 'O(2^n)';
  const parts: string[] = [];
  if (c.poly === 1) parts.push('n'); else if (c.poly > 1) parts.push(`n^${c.poly}`);
  if (c.log === 1) parts.push('log n'); else if (c.log > 1) parts.push(`log^${c.log} n`);
  return parts.length ? `O(${parts.join(' ')})` : 'O(1)';
}

const LINEAR_METHODS = new Set(['indexOf', 'lastIndexOf', 'includes', 'find', 'findIndex', 'findLast', 'slice', 'splice', 'concat', 'join', 'reverse', 'fill', 'flat', 'split', 'toString', 'trim', 'substring', 'substr', 'localeCompare']);
const CALLBACK_LOOPS = new Set(['map', 'forEach', 'filter', 'reduce', 'reduceRight', 'some', 'every', 'flatMap']);
const walk = (n: ts.Node, f: (n: ts.Node) => void): void => { f(n); ts.forEachChild(n, (c) => walk(c, f)); };
const isLoop = (n: ts.Node): n is ts.IterationStatement => ts.isForStatement(n) || ts.isWhileStatement(n) || ts.isDoStatement(n) || ts.isForOfStatement(n) || ts.isForInStatement(n);
const isFn = (n: ts.Node): n is ts.FunctionLikeDeclaration => ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n);
const names = (n: ts.Node): Set<string> => { const s = new Set<string>(); walk(n, (x) => { if (ts.isIdentifier(x)) s.add(x.text); }); return s; };
const HALVING = /(\/\s*2\b|>>\s*1\b|>>=\s*1\b|\*=\s*2\b|<<=?\s*1\b|\/=\s*2\b|Math\.(floor|trunc)\([^)]*\/\s*2)/;

interface Ctx { assumptions: Set<string>; reasons: string[]; low: boolean }

function loopFactor(n: ts.IterationStatement, ctx: Ctx, outerLoopDepthVars: Set<string>): Cost {
  const txt = n.getText();
  if (ts.isForStatement(n)) {
    const inc = n.incrementor?.getText() ?? '';
    if (/(\*=|\/=|>>=|<<=|\*\s*2|\/\s*2)/.test(inc)) return LOG;
    const cond = n.condition?.getText() ?? '';
    if (/^\w+\s*<=?\s*\d+$/.test(cond) && /^\w+(\+\+|\+=\s*1)/.test(inc)) { ctx.assumptions.add('Loops bounded by a literal (like i < 26) are treated as constant.'); return ONE; }
    return LIN;
  }
  if (ts.isWhileStatement(n) || ts.isDoStatement(n)) {
    const body = n.statement.getText();
    if (HALVING.test(body)) return LOG;
    if (/\b(mid|middle|m)\b\s*=[^=]/.test(body) && /(lo|left|l|low)\s*=/.test(body) && /(hi|right|r|high)\s*=/.test(body)) return LOG;
    // a pointer declared outside the enclosing loop, advanced here and used as an index or in the condition: amortized across the outer loop
    if (outerLoopDepthVars.size) {
      const cond = ts.isWhileStatement(n) ? names(n.expression) : names((n as ts.DoStatement).expression);
      for (const m of body.matchAll(/\b([A-Za-z_$][\w$]*)\s*(\+\+|--|\+=|-=)|(\+\+|--)\s*([A-Za-z_$][\w$]*)/g)) {
        const v = m[1] ?? m[4]!;
        if (outerLoopDepthVars.has(v)) continue;
        if (cond.has(v) || new RegExp(`\\[[^\\]]*\\b${v}\\b[^\\]]*\\]`).test(body)) { ctx.assumptions.add(`The inner while loop advances "${v}", which is declared outside the outer loop, so its total movement is counted once (amortized).`); return ONE; }
      }
    }
    return LIN;
  }
  return LIN; // for-of / for-in
}

function hiddenCost(call: ts.CallExpression): Cost {
  const e = call.expression;
  if (ts.isPropertyAccessExpression(e)) {
    const m = e.name.text;
    if (m === 'sort' || m === 'toSorted') return { poly: 1, log: 1, exp: false };
    if (LINEAR_METHODS.has(m)) return LIN;
    if (m === 'from' && ts.isIdentifier(e.expression) && e.expression.text === 'Array') return LIN;
  }
  return ONE;
}

function bodyCost(n: ts.Node, ctx: Ctx, vars: Set<string>): Cost {
  let best = ONE;
  const visit = (x: ts.Node): Cost => {
    if (isFn(x) && x !== n) return ONE; // nested function bodies count where they are called or passed as callbacks (below)
    if (isLoop(x)) {
      const f = loopFactor(x, ctx, vars);
      const declared = new Set(vars); if (ts.isForStatement(x) || ts.isForOfStatement(x) || ts.isForInStatement(x)) walk(x.initializer ?? x, (y) => { if (ts.isIdentifier(y)) declared.add(y.text); });
      const inner = bodyCost(ts.isForStatement(x) || ts.isForOfStatement(x) || ts.isForInStatement(x) || ts.isWhileStatement(x) || ts.isDoStatement(x) ? x.statement : x, ctx, declared);
      // work inside the loop header (e.g. arr.indexOf in the condition) repeats each iteration too
      return mul(f, inner);
    }
    if (ts.isCallExpression(x)) {
      let c = hiddenCost(x);
      if (ts.isPropertyAccessExpression(x.expression) && CALLBACK_LOOPS.has(x.expression.name.text)) {
        const cb = x.arguments.find((a) => ts.isArrowFunction(a) || ts.isFunctionExpression(a));
        c = mul(LIN, cb ? bodyCost((cb as ts.FunctionLikeDeclaration).body ?? cb, ctx, vars) : ONE);
        return c;
      }
      for (const a of x.arguments) c = max(c, visit(a));
      if (rank(c) < rank(hiddenCost(x))) c = hiddenCost(x);
      return max(c, visit(x.expression));
    }
    if (ts.isSpreadElement(x)) return LIN;
    let c = ONE; ts.forEachChild(x, (ch) => { c = max(c, visit(ch)); }); return c;
  };
  if (isFn(n)) { if (n.body) ts.forEachChild(n.body, (ch) => { best = max(best, visit(ch)); }); } else best = visit(n);
  return best;
}

interface RecInfo { name: string; calls: number; inLoop: boolean; halving: boolean; structural: boolean; memo: boolean }
function recursion(fn: ts.FunctionLikeDeclaration, name: string): RecInfo | null {
  let calls = 0, inLoop = false, halving = false, structural = false;
  const visit = (n: ts.Node, loop: boolean) => {
    if (ts.isCallExpression(n) && ((ts.isIdentifier(n.expression) && n.expression.text === name) || (ts.isPropertyAccessExpression(n.expression) && n.expression.expression.kind === ts.SyntaxKind.ThisKeyword && n.expression.name.text === name))) {
      calls++; if (loop) inLoop = true;
      const args = n.arguments.map((a) => a.getText()).join(',');
      if (HALVING.test(args) || /\bmid\b/.test(args)) halving = true;
      if (/\.(left|right|next|children|child)\b|\[[^\]]*\]\s*\)/.test(args) && /\.(left|right|next|children)\b/.test(args)) structural = true;
    }
    ts.forEachChild(n, (c) => visit(c, loop || isLoop(n)));
  };
  if (fn.body) visit(fn.body, false);
  if (!calls) return null;
  const txt = fn.getText();
  return { name, calls, inLoop, halving, structural, memo: /\b(memo|cache|dp|table|seen|visited|computed)\b|new Map\(|new Set\(/i.test(txt) };
}

function fnName(n: ts.FunctionLikeDeclaration): string {
  if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n) || ts.isFunctionExpression(n)) && n.name && ts.isIdentifier(n.name)) return n.name.text;
  if (n.parent && ts.isVariableDeclaration(n.parent) && ts.isIdentifier(n.parent.name)) return n.parent.name.text;
  return '';
}

export function analyzeComplexity(code: string, entry?: string): StaticComplexity {
  const sf = ts.createSourceFile('solution.ts', code, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const ctx: Ctx = { assumptions: new Set(['n stands for the size of the main input; different input sizes (n, m) are not distinguished.']), reasons: [], low: false };
  const fns: ts.FunctionLikeDeclaration[] = [];
  walk(sf, (n) => { if (isFn(n)) fns.push(n); });
  const roots = fns.filter((f) => { let p = f.parent; while (p) { if (isFn(p)) return false; p = p.parent; } return true; });
  if (!roots.length) return { time: 'O(1)', space: 'O(1)', confidence: 'low', reasons: ['No function was found in the code.'], assumptions: [...ctx.assumptions] };

  let time = ONE, spaceHeap = ONE, spaceStack = ONE;
  const target = entry ? roots.filter((r) => fnName(r) === entry || fnName(r) === '') : roots;
  for (const r of (target.length ? target : roots)) {
    const name = fnName(r);
    const all: ts.FunctionLikeDeclaration[] = []; walk(r, (n) => { if (isFn(n)) all.push(n); });
    let c = bodyCost(r, ctx, new Set());
    // nested helper functions that recurse (the usual shape: solve() containing a dfs helper)
    for (const f of all) {
      const nm = fnName(f); if (!nm) continue;
      const rec = recursion(f, nm); if (!rec) continue;
      const work = bodyCost(f, ctx, new Set());
      let rc: Cost; let stack: Cost = LIN; let why: string;
      if (rec.inLoop) { rc = { poly: 0, log: 0, exp: true }; why = `"${nm}" calls itself inside a loop (backtracking-style): the call tree grows exponentially in the worst case.`; ctx.low = true; }
      else if (rec.structural) { rc = mul(LIN, max(work, ONE)); why = `"${nm}" recurses over a tree/list structure: each node is visited once, so work is proportional to the number of nodes.`; ctx.assumptions.add('Recursion over a tree or list is measured in nodes (n = number of nodes); stack depth is the height h.'); stack = ONE; }
      else if (rec.halving) { rc = rec.calls >= 2 ? mul(LOG, LIN) : mul(LOG, max(work, ONE)); if (rec.calls >= 2 && rank(work) < rank(LIN)) rc = LIN; why = `"${nm}" shrinks its input by about half each call${rec.calls >= 2 ? ' and makes two calls' : ''}.`; stack = LOG; }
      else if (rec.calls >= 2 && !rec.memo) { rc = { poly: 0, log: 0, exp: true }; why = `"${nm}" makes ${rec.calls} recursive calls per invocation without remembering results, so subproblems repeat: exponential.`; ctx.low = true; }
      else if (rec.calls >= 2) { rc = mul(LIN, max(work, ONE)); why = `"${nm}" has overlapping calls but appears to cache results (memo/Map/dp found); each distinct state is computed once.`; ctx.assumptions.add('With memoization the number of distinct states is assumed proportional to n (it may be n·m for two-parameter states).'); ctx.low = true; }
      else { rc = mul(LIN, max(work, ONE)); why = `"${nm}" makes one recursive call per invocation and shrinks by a constant step: depth is linear.`; }
      ctx.reasons.push(why); c = max(c, rc); spaceStack = max(spaceStack, stack);
    }
    time = max(time, c);
    // heap space: growing containers
    const grows = /\b(push|set|add|unshift)\s*\(|\[[^\]]+\]\s*=[^=]/.test(r.getText());
    const allocs = /new\s+(Map|Set|Array)\b|\bArray\.from\b|\bArray\(|\.slice\(|\.concat\(|\.split\(|\.map\(|\.filter\(|\[\s*\.\.\.|\.flat\(|\.sort\(\)/.test(r.getText());
    const containers = /(const|let|var)\s+\w+\s*(:[^=]+)?=\s*(\[\]|\{\}|new\s+(Map|Set)\b)/.test(r.getText());
    const two = /new\s+Array\([^)]*\)\s*\.fill\(\s*(new\s+Array|Array\.from|\[\])|Array\.from\([^)]*\)\s*\.map\([^)]*(Array|new Array)|\bdp\s*=\s*Array\.from\([^)]*Array\.from|\.map\(\s*\(\)\s*=>\s*(new Array|Array\.from)/.test(r.getText());
    if (two) spaceHeap = max(spaceHeap, { poly: 2, log: 0, exp: false }); else if ((containers && grows) || allocs) spaceHeap = max(spaceHeap, LIN);
    if (name) ctx.reasons.push(`Analysed "${name}".`);
  }
  if (time.poly > 0 && !time.exp) ctx.reasons.push(`Deepest nesting of work proportional to n: ${time.poly}.`);
  const space = max(spaceHeap, spaceStack);
  return { time: costString(time), space: costString(space), confidence: ctx.low || time.exp ? 'low' : 'medium', reasons: ctx.reasons, assumptions: [...ctx.assumptions] };
}

const isBigO = (s: string) => /O\s*\([^)]*\)/.test(s);
/** Pulls "O(...)" claims out of model text, tagging each as time or space from the words around it. */
export function extractClaims(text: string): { text: string; kind: 'time' | 'space' }[] {
  const out: { text: string; kind: 'time' | 'space' }[] = [];
  for (const line of text.split('\n')) {
    const ms = [...line.matchAll(/O\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)];
    if (!ms.length || !isBigO(line)) continue;
    const l = line.toLowerCase();
    const space = /(space|memory|auxiliary|stack)/.test(l), time = /(time|runtime|run time|operations|steps|iterations)/.test(l);
    for (const m of ms) { const kind = space && !(time && l.indexOf('time') < l.indexOf('space') && m.index! < l.indexOf('space')) ? 'space' : time ? 'time' : space ? 'space' : 'time'; out.push({ text: `O(${m[1]})`, kind }); }
  }
  return out.slice(0, 12);
}

/** Compares the model's claims with the static estimate. Only the learner's own code is analysed; no verdict is stronger than "consistent / disagrees". */
export function crossCheck(text: string, st: StaticComplexity): ComplexityCheck {
  const claims = extractClaims(text).map((c) => {
    const est = c.kind === 'time' ? st.time : st.space;
    const same = normalizeBigO(c.text) === normalizeBigO(est);
    return { text: c.text, kind: c.kind, verdict: (same ? 'consistent' : 'disagrees') as 'consistent' | 'disagrees' };
  });
  return { time: st.time, space: st.space, confidence: st.confidence, reasons: st.reasons, assumptions: st.assumptions, claims };
}
