import ts from 'typescript';
import type { Finding, ProblemSpec, RunResult, TestResult } from '../../shared/types.ts';

/**
 * Wrong Answer Detective: deterministic diagnostics.
 *
 * Every rule looks only at (a) the failing/passing test data, (b) the run status/error text, (c) the learner's AST.
 * A finding's confidence says how much the evidence supports it:
 *   certain  - directly observed (e.g. the exception text, a wrong return type)
 *   likely   - a known pattern whose evidence is present in this run
 *   possible - consistent with the data, but other explanations exist (never presented as fact)
 * Infrastructure problems (sandbox crash, bad test setup) are reported as such and never as an algorithm mistake.
 */

export interface DiagnoseInput { code: string; spec: ProblemSpec; run: Pick<RunResult, 'status' | 'results' | 'message' | 'diagnostics' | 'passed' | 'total'> }

const show = (v: unknown, max = 120): string => { let s: string; try { s = JSON.stringify(v) ?? 'undefined'; } catch { s = String(v); } return s.length > max ? s.slice(0, max) + '…' : s; };
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const kindOf = (v: unknown): string => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

// ---------- static helpers ----------
interface Ast { sf: ts.SourceFile; code: string }
function parse(code: string): Ast { return { sf: ts.createSourceFile('solution.ts', code, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS), code }; }
const lineOf = (a: Ast, n: ts.Node) => a.sf.getLineAndCharacterOfPosition(n.getStart(a.sf)).line + 1;
function walk(n: ts.Node, f: (n: ts.Node) => void): void { f(n); ts.forEachChild(n, (c) => walk(c, f)); }
const isLoop = (n: ts.Node): n is ts.IterationStatement => ts.isForStatement(n) || ts.isWhileStatement(n) || ts.isDoStatement(n) || ts.isForOfStatement(n) || ts.isForInStatement(n);
const idents = (n: ts.Node): Set<string> => { const s = new Set<string>(); walk(n, (x) => { if (ts.isIdentifier(x)) s.add(x.text); }); return s; };

function maxLoopDepth(n: ts.Node, d = 0): { depth: number; node?: ts.Node } {
  const here = isLoop(n) ? d + 1 : d;
  let best: { depth: number; node?: ts.Node } = { depth: here, node: isLoop(n) ? n : undefined };
  ts.forEachChild(n, (c) => { const r = maxLoopDepth(c, here); if (r.depth > best.depth) best = r; });
  return best;
}
/** Array methods that scan or copy: an O(n) call hidden inside a loop. */
const HIDDEN_LINEAR = new Set(['indexOf', 'includes', 'find', 'findIndex', 'filter', 'some', 'every', 'slice', 'splice', 'concat', 'lastIndexOf']);
function hiddenLinearInLoop(a: Ast): ts.CallExpression | undefined {
  let hit: ts.CallExpression | undefined;
  const visit = (n: ts.Node, inLoop: boolean) => {
    if (hit) return;
    if (inLoop && ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && HIDDEN_LINEAR.has(n.expression.name.text)) hit = n;
    ts.forEachChild(n, (c) => visit(c, inLoop || isLoop(n)));
  };
  visit(a.sf, false);
  return hit;
}

interface FnInfo { name: string; node: ts.FunctionLikeDeclaration; selfCalls: number }
function functions(a: Ast): FnInfo[] {
  const out: FnInfo[] = [];
  walk(a.sf, (n) => {
    if (!(ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n))) return;
    let name = '';
    if (!ts.isArrowFunction(n) && n.name && ts.isIdentifier(n.name)) name = n.name.text;
    else if (n.parent && ts.isVariableDeclaration(n.parent) && ts.isIdentifier(n.parent.name)) name = n.parent.name.text;
    if (!name) return;
    let selfCalls = 0;
    walk(n, (x) => {
      if (!ts.isCallExpression(x)) return;
      const c = x.expression;
      if ((ts.isIdentifier(c) && c.text === name) || (ts.isPropertyAccessExpression(c) && c.expression.kind === ts.SyntaxKind.ThisKeyword && c.name.text === name)) selfCalls++;
    });
    out.push({ name, node: n, selfCalls });
  });
  return out;
}
const hasBranch = (n: ts.Node): boolean => {
  let b = false;
  walk(n, (x) => { if (ts.isIfStatement(x) || ts.isConditionalExpression(x) || ts.isSwitchStatement(x) || (ts.isBinaryExpression(x) && (x.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || x.operatorToken.kind === ts.SyntaxKind.BarBarToken))) b = true; });
  return b;
};
const mentionsMemo = (a: Ast): boolean => /\b(memo|cache|dp|seen|visited|Map|mem)\b/i.test(a.code);

function writesTo(n: ts.Node, names: Set<string>): boolean {
  let w = false;
  walk(n, (x) => {
    if (ts.isBinaryExpression(x) && x.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && x.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      if (ts.isIdentifier(x.left) && names.has(x.left.text)) w = true;
      if (ts.isArrayLiteralExpression(x.left) && x.left.elements.some((e) => ts.isIdentifier(e) && names.has(e.text))) w = true; // [a, b] = [b, a]
    }
    if ((ts.isPrefixUnaryExpression(x) || ts.isPostfixUnaryExpression(x)) && (x.operator === ts.SyntaxKind.PlusPlusToken || x.operator === ts.SyntaxKind.MinusMinusToken) && ts.isIdentifier(x.operand) && names.has(x.operand.text)) w = true;
  });
  return w;
}
const exitsLoop = (body: ts.Node): boolean => { let e = false; walk(body, (x) => { if (ts.isBreakStatement(x) || ts.isReturnStatement(x) || ts.isThrowStatement(x)) e = true; }); return e; };

// ---------- test-data helpers ----------
const isFail = (r: TestResult) => r.status === 'failed';
function inputFeatures(input: unknown): Set<string> {
  const f = new Set<string>();
  const visit = (v: unknown, top: boolean) => {
    if (Array.isArray(v)) {
      if (v.length === 0) f.add('an empty array');
      if (v.length === 1 && top) f.add('a single-element array');
      if (v.length > 0 && v.every(isNum) && new Set(v).size < v.length) f.add('duplicate values');
      if (v.length >= 1000) f.add('a large array');
      v.forEach((x) => visit(x, false));
    } else if (typeof v === 'string') {
      if (v === '') f.add('an empty string');
      if (v.length === 1) f.add('a single-character string');
      if (v.length >= 1000) f.add('a long string');
    } else if (isNum(v)) {
      if (v < 0) f.add('negative numbers');
      if (v === 0) f.add('zeros');
    } else if (v === null) f.add('a null / empty input');
  };
  (Array.isArray(input) ? input : []).forEach((a) => visit(a, true));
  return f;
}

// ---------- rules ----------
type Rule = (ctx: Ctx) => Finding[];
interface Ctx extends DiagnoseInput { ast: Ast; failed: TestResult[]; passed: TestResult[]; fns: FnInfo[] }

const infrastructure: Rule = ({ run }) => {
  const out: Finding[] = [];
  if (run.status === 'INTERNAL_ERROR') out.push({ rule: 'infrastructure-internal', kind: 'infrastructure', category: 'infrastructure', confidence: 'certain', symptom: 'AlgoVault itself failed while running your code. This is not a verdict on your algorithm.', evidence: [run.message ?? 'no message'], hint: 'Run again. If it repeats, check the sandbox status in Settings.', detail: 'The service could not complete the run (compiler or sandbox problem). Nothing can be concluded about your solution from it, and it is not counted as a mistake.' });
  const setup = run.results.filter((r) => r.error?.startsWith('Test setup failed'));
  if (setup.length) out.push({ rule: 'infrastructure-test-setup', kind: 'infrastructure', category: 'infrastructure', confidence: 'certain', symptom: 'A test case could not be prepared. This is a problem with the test data, not your code.', evidence: [setup[0]!.error!], hint: 'Try the other test cases.', detail: 'The harness failed before calling your function. Please report it; it is not your mistake.', tests: setup.map((r) => r.index) });
  if (run.status === 'MEMORY_LIMIT_EXCEEDED') out.push({ rule: 'memory-limit', kind: 'performance', category: 'space complexity', confidence: 'likely', symptom: 'The process ran out of memory.', evidence: [run.message ?? ''], hint: 'What data structure grows with the input here — and does it need to hold everything at once?', detail: 'Look for arrays/maps that keep every intermediate result, copies made inside loops (slice, spread, concat), or unbounded recursion.' });
  if (run.status === 'OUTPUT_LIMIT_EXCEEDED') out.push({ rule: 'output-limit', kind: 'runtime', category: 'debugging', confidence: 'likely', symptom: 'Your code printed far more output than allowed.', evidence: [run.message ?? ''], hint: 'Is a console.log inside a loop that runs many times?', detail: 'Remove logging from hot loops, or log only when i is small.' });
  return out;
};

const syntax: Rule = ({ run }) => {
  const errs = run.diagnostics.filter((d) => d.severity === 'error');
  if (run.status !== 'COMPILE_ERROR' || !errs.length) return [];
  const d = errs[0]!;
  return [{ rule: 'syntax-error', kind: 'syntax', category: 'debugging', confidence: 'certain', symptom: `Your code does not compile (line ${d.line}).`, evidence: errs.slice(0, 3).map((e) => `${e.line}:${e.column} ${e.message}`), hint: `Look at line ${d.line} and the line above it. What does the message say is missing or unexpected?`, detail: 'Syntax errors usually sit at or just before the reported position: an unclosed bracket or brace, a missing comma, or a stray character. Fix the first error first; later ones are often consequences of it.', line: d.line }];
};

type Base = Omit<Finding, 'kind' | 'confidence' | 'evidence' | 'tests'>;
const RUNTIME_PATTERNS: { re: RegExp; make: (m: RegExpExecArray, err: string) => Base }[] = [
  { re: /Maximum call stack size exceeded/, make: () => ({ rule: 'stack-overflow', category: 'recursion', symptom: 'The recursion never stopped (stack overflow).', hint: 'For the smallest input, which call should return without calling itself again — and is that case handled before the recursive call?', detail: 'Either the base case is missing, or the recursive call does not move toward it (for example it passes n instead of n − 1). Trace the first three calls by hand with the failing input; if the arguments do not shrink, that is the bug. Very deep but valid recursion (n ≈ 10⁵) can also overflow: that calls for an iterative version.' }) },
  { re: /Cannot read propert(?:y|ies) of (undefined|null) \(reading '([^']*)'\)/, make: (m) => ({ rule: 'null-deref', category: 'edge-case reasoning', symptom: `You read '${m[2]}' of ${m[1]}.`, hint: `Which variable is ${m[1]} at that moment, and which input makes it so? Is an index one past the end, or a pointer that ran off a linked list/tree?`, detail: 'Common causes: an index equal to array.length (the last valid index is length − 1), a node that is null at the end of a list/tree, or a map lookup that returned undefined. Guard the access, or fix the loop bound so it cannot happen.' }) },
  { re: /(\S+) is not a function/, make: (m) => ({ rule: 'not-a-function', category: 'debugging', symptom: `${m[1]} was called, but it is not a function.`, hint: 'Is the name spelled exactly as the method exists (push vs add, length vs size)? Is the value what you think it is?', detail: 'Arrays have .length (a property, not a call) and .push; Map/Set have .size and .set/.add. A value that is undefined or the wrong type also produces this message.' }) },
  { re: /(\w+) is not defined/, make: (m) => ({ rule: 'undefined-variable', category: 'debugging', symptom: `The name '${m[1]}' is not defined.`, hint: 'Is it a typo, or declared inside a block that has already ended?', detail: '`let`/`const` exist only within the braces they were declared in. Declare the variable before the loop/branch that needs it afterwards.' }) },
  { re: /Cannot access '(\w+)' before initialization/, make: (m) => ({ rule: 'tdz', category: 'debugging', symptom: `'${m[1]}' is used before its declaration runs.`, hint: 'Where is the line that declares it relative to the line that uses it?', detail: 'Move the declaration above its first use.' }) },
  { re: /Assignment to constant variable/, make: () => ({ rule: 'const-assign', category: 'debugging', symptom: 'A const variable was reassigned.', hint: 'Which variable changes over time?', detail: 'Use `let` for variables that are reassigned (counters, pointers, running sums). `const` arrays and maps can still be modified, just not rebound.' }) },
  { re: /Invalid array length/, make: () => ({ rule: 'invalid-array-length', category: 'edge-case reasoning', symptom: 'An array was created with a negative or fractional length.', hint: 'Which expression produces the length, and what is it for the failing input?', detail: 'Check n − 1 with n = 0, and divisions that produce fractions (use Math.floor).' }) },
  { re: /Reduce of empty array with no initial value/, make: () => ({ rule: 'reduce-empty', category: 'edge-case reasoning', symptom: 'reduce() was called on an empty array without an initial value.', hint: 'What should the result be for an empty array?', detail: 'Pass an initial value as the second argument to reduce.' }) },
  { re: /is not iterable/, make: () => ({ rule: 'not-iterable', category: 'debugging', symptom: 'Something that is not iterable was used with for…of / spread / destructuring.', hint: 'What is the value, really? Print it with console.log just before that line.', detail: 'undefined or a plain object are common culprits (use Object.keys/entries for objects).' }) },
  { re: /must return a string|returned list reuses nodes|returned graph reuses nodes|contains a cycle|Tree too large or cyclic|Linked list too long/, make: (_m, e) => ({ rule: 'bad-return-structure', category: 'pointer manipulation', symptom: e.split('\n')[0]!, hint: 'Which pointer assignment could have created a cycle or shared a node?', detail: 'Draw the nodes and arrows before and after your pointer updates. A cycle usually comes from forgetting to set the last node’s next to null, or from updating pointers in the wrong order and losing a node.' }) },
];

const runtime: Rule = ({ run }) => {
  const errs = run.results.filter((r) => r.status === 'error' && r.error && !r.error.startsWith('Test setup failed'));
  if (!errs.length) {
    if (run.status === 'RUNTIME_ERROR' && run.message) return [{ rule: 'load-error', kind: 'runtime', category: 'debugging', confidence: 'certain', symptom: 'Your code could not be loaded or crashed before the tests ran.', evidence: [run.message], hint: 'Does the function have exactly the name given in the starter code? Is anything executed at the top level that can fail?', detail: 'Keep the starter function/class name and signature. Top-level code runs once on load; put logic inside the function.' }];
    return [];
  }
  const first = errs[0]!;
  const text = first.error!;
  const evidence = [text.split('\n')[0]!, `input: ${show(first.input)}`];
  for (const p of RUNTIME_PATTERNS) {
    const m = p.re.exec(text);
    if (!m) continue;
    const f: Finding = { ...p.make(m, text), kind: 'runtime', confidence: 'certain', evidence, tests: errs.map((r) => r.index) };
    const loc = /solution\.js:(\d+)/.exec(text);
    if (loc) f.line = Number(loc[1]) - 1; // the harness wrapper adds one line before the user's code; approximate if types were stripped across lines
    return [f];
  }
  return [{ rule: 'runtime-exception', kind: 'runtime', category: 'debugging', confidence: 'certain', symptom: 'Your code threw an exception.', evidence, hint: 'Which line does the error point to, and what are the values of its variables for this input?', detail: 'Add a console.log just above the failing line (the Console panel shows it), or use the Visualize tab to step through this exact input and see the state when it fails.', tests: errs.map((r) => r.index) }];
};

const performance: Rule = ({ run, ast, fns, passed }) => {
  const timeouts = run.results.filter((r) => r.status === 'timeout');
  if (!timeouts.length && run.status !== 'TIME_LIMIT_EXCEEDED') return [];
  const out: Finding[] = [];
  const idx = timeouts.map((r) => r.index);
  const ev = [`${timeouts.length} test(s) exceeded the time limit`, passed.length ? `${passed.length} other test(s) passed` : 'no test passed'];

  // (1) a loop whose controlling variables are never updated
  let stuck: ts.IterationStatement | undefined;
  walk(ast.sf, (n) => {
    if (stuck || !(ts.isWhileStatement(n) || ts.isDoStatement(n))) return;
    const cond = n.expression;
    if (cond.kind === ts.SyntaxKind.TrueKeyword) { if (!exitsLoop(n.statement)) stuck = n; return; }
    const names = idents(cond);
    let calls = false; walk(cond, (x) => { if (ts.isCallExpression(x)) calls = true; });
    if (names.size && !calls && !writesTo(n.statement, names)) stuck = n;
  });
  if (stuck) {
    const ln = lineOf(ast, stuck);
    out.push({ rule: 'infinite-loop', kind: 'performance', category: 'loop boundaries', confidence: 'likely', symptom: `The loop on line ${ln} may never end: nothing inside it changes the variables in its condition${exitsLoop(stuck.statement) ? ', so only a break/return can end it' : ''}.`, evidence: [`line ${ln}: ${stuck.getText(ast.sf).split('\n')[0]!.slice(0, 80)}`, ev[0]!], hint: 'Which variable decides whether this loop continues — and where does it change?', detail: 'Every path through the loop body must move the loop toward its exit (increment an index, move a pointer, shrink a range). If only some branches update the variable, the other branches loop forever. In the Visualize tab, the same line repeating with unchanged variables confirms it.', line: ln, tests: idx });
  }

  // (2) binary search that does not shrink the range
  walk(ast.sf, (n) => {
    if (!ts.isWhileStatement(n) || !ts.isBinaryExpression(n.expression)) return;
    const op = n.expression.operatorToken.kind;
    if (!(op === ts.SyntaxKind.LessThanToken || op === ts.SyntaxKind.LessThanEqualsToken) || !ts.isIdentifier(n.expression.left) || !ts.isIdentifier(n.expression.right)) return;
    const lo = n.expression.left.text, hi = n.expression.right.text;
    walk(n.statement, (x) => {
      if (!ts.isBinaryExpression(x) || x.operatorToken.kind !== ts.SyntaxKind.EqualsToken || !ts.isIdentifier(x.left) || !ts.isIdentifier(x.right)) return;
      if ((x.left.text === lo || x.left.text === hi) && /mid/i.test(x.right.text)) {
        const ln = lineOf(ast, x);
        out.push({ rule: 'bsearch-no-progress', kind: 'performance', category: 'binary search boundaries', confidence: op === ts.SyntaxKind.LessThanEqualsToken ? 'likely' : 'possible', symptom: `Line ${ln} sets ${x.left.text} = ${x.right.text} without ±1; the search range may stop shrinking.`, evidence: [`loop condition: ${lo} ${op === ts.SyntaxKind.LessThanToken ? '<' : '<='} ${hi}`, `line ${ln}: ${x.getText(ast.sf)}`], hint: `When ${lo} and ${hi} are adjacent (or equal), what is mid — and does this assignment move the range?`, detail: `With an inclusive range (${lo} <= ${hi}) mid has been tested, so exclude it: mid + 1 / mid − 1. With a half-open range (${lo} < ${hi}) one update may keep mid, but then mid must round toward the side that guarantees progress. Pick one convention and apply it to the loop condition, both updates and the initial ${hi}.`, line: ln, tests: idx });
      }
    });
  });

  // (3) complexity
  const d = maxLoopDepth(ast.sf);
  const hidden = hiddenLinearInLoop(ast);
  const branching = fns.find((f) => f.selfCalls >= 2);
  if (branching && !mentionsMemo(ast)) {
    const ln = lineOf(ast, branching.node);
    out.push({ rule: 'exponential-recursion', kind: 'performance', category: 'dynamic programming', confidence: 'likely', symptom: `${branching.name} calls itself ${branching.selfCalls} times per call and nothing is cached: the same subproblems are probably recomputed.`, evidence: [...ev, `line ${ln}`], hint: 'If you call it twice with the same arguments, do you do the same work twice? What could remember the answer?', detail: 'Overlapping subproblems make plain recursion exponential. Add memoization (a Map keyed by the arguments) or build the answers bottom-up in a table. The Visualize tab shows repeated calls with identical arguments.', line: ln, tests: idx });
  } else if (d.depth >= 2 && d.node) {
    const ln = lineOf(ast, d.node);
    out.push({ rule: 'quadratic-loops', kind: 'performance', category: 'complexity analysis', confidence: passed.length ? 'likely' : 'possible', symptom: `Nested loops (depth ${d.depth}) at line ${ln}: work grows roughly with n^${d.depth}, and a large input timed out.`, evidence: ev, hint: 'For each element of the outer loop, what is the inner loop searching for? Could that question be answered in O(1) with extra memory, or by sorting first?', detail: 'Typical rewrites: remember what you have seen in a Map/Set (turns a search into a lookup), sort and use two pointers, or keep a running prefix sum. Check the constraints: if n can be 10⁵, an O(n²) loop does ~10¹⁰ operations. The Complexity Lab lets you measure this.', line: ln, tests: idx });
  } else if (hidden) {
    const ln = lineOf(ast, hidden);
    out.push({ rule: 'hidden-linear-call', kind: 'performance', category: 'complexity analysis', confidence: 'likely', symptom: `.${(hidden.expression as ts.PropertyAccessExpression).name.text}() on line ${ln} scans or copies the array and sits inside a loop — O(n) work in each of O(n) iterations.`, evidence: ev, hint: 'What does this method do internally, and how many elements does it touch?', detail: 'indexOf/includes/find/filter/slice are loops in disguise. Replace membership tests with a Set or Map, and avoid slicing inside loops (pass indices instead).', line: ln, tests: idx });
  }
  if (!out.length) out.push({ rule: 'timeout-unknown', kind: 'performance', category: 'complexity analysis', confidence: 'possible', symptom: 'The time limit was exceeded and no obvious cause was found in the code.', evidence: ev, hint: 'How does the running time grow when the input doubles? Which line runs most often?', detail: 'Either the algorithm is too slow for the largest input, or an infinite loop depends on data. Trace a small input with the Visualize tab, then estimate the number of operations for the largest input.', tests: idx });
  return out;
};

const msKey = (a: unknown[]): string => JSON.stringify(a.map((x) => JSON.stringify(x)).sort());
const sameMultiset = (a: unknown[], b: unknown[]): boolean => a.length === b.length && msKey(a) === msKey(b);
const J = JSON.stringify;

const wrongAnswer: Rule = ({ failed, passed, spec, ast, code }) => {
  if (!failed.length) return [];
  const out: Finding[] = [];
  const f0 = failed[0]!;
  const idx = failed.map((r) => r.index);
  const ev = (r: TestResult) => [`input: ${show(r.input)}`, `expected: ${show(r.expected)}`, `actual: ${show(r.actual)}`];

  // wrong type of result
  const typeMismatch = failed.filter((r) => kindOf(r.actual) !== kindOf(r.expected));
  if (typeMismatch.length) {
    const r = typeMismatch[0]!;
    const nothing = r.actual === null;
    out.push({ rule: nothing && !/\breturn\b/.test(code) ? 'missing-return' : 'wrong-return-type', kind: 'wrong-answer', category: 'return values', confidence: 'certain', symptom: nothing ? `Your function returned nothing (undefined/null) where ${kindOf(r.expected)} ${show(r.expected, 40)} was expected.` : `Your function returned ${kindOf(r.actual)} where a ${kindOf(r.expected)} was expected.`, evidence: ev(r), hint: nothing ? 'Does every path through your function end in a return statement — including the case where nothing is found?' : `What type does the problem ask for (${spec.returns.type})? What are you returning at the end?`, detail: nothing ? 'A function that reaches its end without `return` gives undefined. Add the final return for the "not found / empty" path, and check that early returns are inside the right branch.' : 'Compare what you return with the signature. Typical slips: an index instead of the value (or the reverse), a count instead of a boolean, the original array instead of the result.', tests: typeMismatch.map((x) => x.index) });
  }

  // numeric answers off by a constant
  const numeric = failed.filter((r) => isNum(r.actual) && isNum(r.expected));
  if (numeric.length === failed.length) {
    const diffs = numeric.map((r) => (r.actual as number) - (r.expected as number));
    if (diffs.every((x) => x === diffs[0]) && Math.abs(diffs[0]!) === 1) {
      out.push({ rule: 'off-by-one-result', kind: 'wrong-answer', category: 'off-by-one', confidence: failed.length > 1 ? 'likely' : 'possible', symptom: `Your answer is ${diffs[0]! > 0 ? 'one too large' : 'one too small'} in ${failed.length === 1 ? 'the failing test' : `all ${failed.length} failing tests`}.`, evidence: ev(f0), hint: diffs[0]! > 0 ? 'Are you counting something once too often — a counter that starts at 1 instead of 0, or a loop that runs one step too far?' : 'Are you missing the first or last element, or starting a count at 0 when it should be 1?', detail: 'A constant ±1 error points to a boundary: loop start/end (< vs <=), initial values of counters, 0-based vs 1-based lengths (n elements have n − 1 gaps), or an inclusive vs exclusive range. Re-do the smallest failing input by hand and note where your code and your hand calculation first differ.', tests: idx });
    } else if (numeric.every((r) => r.actual === 0)) {
      out.push({ rule: 'always-zero', kind: 'wrong-answer', category: 'edge-case reasoning', confidence: 'possible', symptom: 'Your function returned 0 in every failing test.', evidence: ev(f0), hint: 'Is the result ever updated, or does a condition never become true?', detail: 'A result that stays at its initial value usually means the update line is never reached (condition too strict) or updates a different variable.', tests: idx });
    }
  }

  // arrays
  const arrs = failed.filter((r) => Array.isArray(r.actual) && Array.isArray(r.expected));
  if (arrs.length) {
    const r = arrs[0]!;
    const a = r.actual as unknown[], e = r.expected as unknown[];
    const distinct = new Set(a.map((x) => J(x))).size;
    if (a.length === e.length && sameMultiset(a, e) && spec.compare === 'exact') {
      out.push({ rule: 'wrong-order', kind: 'wrong-answer', category: 'return values', confidence: 'certain', symptom: 'You returned the right elements in the wrong order.', evidence: ev(r), hint: 'Does the problem fix an order (original order, sorted, by index)? What order does your loop produce?', detail: 'This problem is checked in order. Check whether you build the result front-to-back or back-to-front, and whether you sort when you should not (or the opposite).', tests: [r.index] });
    } else if (a.length === 0 && e.length > 0) {
      out.push({ rule: 'empty-result', kind: 'wrong-answer', category: 'edge-case reasoning', confidence: 'likely', symptom: 'You returned an empty array, but answers exist.', evidence: ev(r), hint: 'Which condition guards the push/return — can it ever be true for this input?', detail: 'Walk the failing input through your code and find the first place you expected a push or return to happen. Often a comparison is reversed (< vs >), a bound excludes the answer, or a check happens before the data is ready.', tests: [r.index] });
    } else if (a.length === e.length - 1 && J(a) === J(e.slice(0, a.length))) {
      out.push({ rule: 'missing-last', kind: 'wrong-answer', category: 'loop boundaries', confidence: 'likely', symptom: 'Your result is the expected one without its last element.', evidence: ev(r), hint: 'Does your loop reach the final index/element, and is the last group/window emitted after the loop ends?', detail: 'Two classic causes: `i < n - 1` stopping early, and code that only emits a value when it sees the *next* element, so the last one is never emitted. Handle the remainder after the loop.', tests: [r.index] });
    } else if (a.length === e.length - 1 && J(a) === J(e.slice(1))) {
      out.push({ rule: 'missing-first', kind: 'wrong-answer', category: 'loop boundaries', confidence: 'likely', symptom: 'Your result is the expected one without its first element.', evidence: ev(r), hint: 'Does your loop start at index 0, or is the first element handled by special code?', detail: 'Check the loop start (i = 1 vs i = 0) and any special-casing of the first element.', tests: [r.index] });
    } else if (a.length > e.length && e.every((x) => a.some((y) => J(y) === J(x)))) {
      out.push({ rule: 'extra-or-duplicate', kind: 'wrong-answer', category: 'edge-case reasoning', confidence: distinct < a.length ? 'likely' : 'possible', symptom: 'Your result contains everything expected plus extra items' + (distinct < a.length ? ' (including duplicates).' : '.'), evidence: ev(r), hint: 'Can the same element or combination be produced twice? What stops it?', detail: 'Duplicates usually come from not skipping equal neighbours after sorting, from revisiting a node without a visited set, or from counting both (a, b) and (b, a). Extra items can also mean a condition that is too permissive.', tests: [r.index] });
    }
    // Two Sum style: the same index twice
    if (a.length === 2 && e.length === 2 && isNum(a[0]) && a[0] === a[1] && e[0] !== e[1]) {
      out.push({ rule: 'same-element-twice', kind: 'wrong-answer', category: 'hash-map operations', confidence: 'certain', symptom: 'You returned the same index twice; an element cannot be paired with itself.', evidence: ev(r), hint: 'In which order do you (1) look for the complement and (2) store the current element? What happens when an element is its own complement?', detail: 'If you insert the current element into the map before checking for its complement, a value such as 3 with target 6 matches itself. Check first, store afterwards (or compare indices).', tests: [r.index] });
    }
  }

  // booleans
  if (failed.every((r) => typeof r.actual === 'boolean' && typeof r.expected === 'boolean')) {
    const fp = failed.filter((r) => r.actual === true).length;
    const fn = failed.length - fp;
    out.push({ rule: 'boolean-bias', kind: 'wrong-answer', category: 'invalid assumptions', confidence: failed.length > 1 && (fp === 0 || fn === 0) ? 'likely' : 'possible', symptom: fp === failed.length ? 'You return true where false is expected (too permissive).' : fn === failed.length ? 'You return false where true is expected (too strict).' : 'You are wrong in both directions.', evidence: ev(f0), hint: fp === failed.length ? 'What case is your check accepting that it should reject? Which condition did you forget to test?' : fn === failed.length ? 'What valid case does your check reject? Is an early `return false` firing too soon, or a condition too strict?' : 'Check the comparison operators and the order of your checks.', detail: 'Write down the smallest input where your answer differs from the expected one and ask: which rule of the problem does that input exercise? Then find the line of your code that should have handled it.', tests: idx });
  }

  // strings
  const strs = failed.filter((r) => typeof r.actual === 'string' && typeof r.expected === 'string');
  if (strs.length) {
    const r = strs[0]!; const a = r.actual as string, e = r.expected as string;
    if (a !== e && a.toLowerCase() === e.toLowerCase()) out.push({ rule: 'string-case', kind: 'wrong-answer', category: 'return values', confidence: 'certain', symptom: 'Your string differs only in letter case.', evidence: ev(r), hint: 'Which step changes case, and should it?', detail: 'Check toLowerCase/toUpperCase calls and comparisons.', tests: [r.index] });
    else if (a !== e && a.trim() === e.trim()) out.push({ rule: 'string-whitespace', kind: 'wrong-answer', category: 'return values', confidence: 'certain', symptom: 'Your string differs only in leading/trailing whitespace.', evidence: ev(r), hint: 'Are you appending a separator after the last item?', detail: 'Join with `join(" ")` or trim the result instead of adding a separator inside the loop.', tests: [r.index] });
  }

  // edge-case correlation: a feature present in every failing input and in no passing input
  if (passed.length) {
    const ff = failed.map((r) => inputFeatures(r.input));
    const pf = passed.map((r) => inputFeatures(r.input));
    const common = [...ff[0]!].filter((x) => ff.every((s) => s.has(x)) && pf.every((s) => !s.has(x)));
    if (common.length) out.push({ rule: 'edge-case-correlation', kind: 'wrong-answer', category: 'edge-case reasoning', confidence: failed.length > 1 ? 'likely' : 'possible', symptom: `Every failing test contains ${common[0]}; none of the passing tests do.`, evidence: [`failing: ${failed.map((r) => `#${r.index + 1}`).join(', ')}`, `passing: ${passed.map((r) => `#${r.index + 1}`).join(', ')}`], hint: `What does your code do with ${common[0]}? Is that case handled, or does an assumption (non-empty, positive, distinct values) break?`, detail: 'This is a correlation in the test data, not proof. Run your code on the smallest failing input and compare each step with what you expect; the first difference is the bug.', tests: idx });
  }

  out.push(...staticChecks(ast, failed));
  return out;
};

/** Code patterns that commonly cause wrong answers; reported only when a test actually failed. */
function staticChecks(ast: Ast, failed: TestResult[]): Finding[] {
  const out: Finding[] = [];
  const idx = failed.map((r) => r.index);
  const ev = failed[0] ? [`failing input: ${show(failed[0].input)}`] : [];
  walk(ast.sf, (n) => {
    if (ts.isForStatement(n) && n.condition && ts.isBinaryExpression(n.condition)) {
      const c = n.condition; const ln = lineOf(ast, n);
      if (c.operatorToken.kind === ts.SyntaxKind.LessThanEqualsToken && /\.length\b/.test(c.right.getText(ast.sf)) && !/\.length\s*-\s*1/.test(c.right.getText(ast.sf))) {
        out.push({ rule: 'loop-le-length', kind: 'static', category: 'loop boundaries', confidence: 'possible', symptom: `The loop on line ${ln} runs while ${c.getText(ast.sf)}: the last index is length − 1, so the final iteration is out of range.`, evidence: [...ev, `line ${ln}`], hint: 'What is the last valid index of an array with n elements?', detail: 'Arrays are 0-indexed: valid indices are 0 … length − 1. Use `<` unless you deliberately treat the extra step specially (and guard the access).', line: ln, tests: idx });
      }
      if (c.operatorToken.kind === ts.SyntaxKind.LessThanToken && /\.length\s*-\s*1\b/.test(c.right.getText(ast.sf)) && ts.isIdentifier(c.left)) {
        const v = c.left.text;
        if (!new RegExp(`\\b${v}\\s*\\+\\s*1\\b|\\+\\+\\s*${v}\\b`).test(n.statement.getText(ast.sf))) {
          out.push({ rule: 'loop-skips-last', kind: 'static', category: 'loop boundaries', confidence: 'possible', symptom: `The loop on line ${ln} stops one element early (${c.getText(ast.sf)}) but its body never looks at ${v} + 1.`, evidence: [...ev, `line ${ln}`], hint: 'Why does the loop stop before the last element — does the body need a "next" element?', detail: 'Stopping at length − 1 is right only when the body compares with the following element. Otherwise the last element is never processed.', line: ln, tests: idx });
        }
      }
    }
    // map.set / set.add before the lookup in the same loop body
    if (isLoop(n)) {
      const sets: Record<string, number> = {}; const reads: Record<string, number> = {};
      walk(n.statement, (x) => {
        if (ts.isCallExpression(x) && ts.isPropertyAccessExpression(x.expression) && ts.isIdentifier(x.expression.expression)) {
          const m = x.expression.expression.text, name = x.expression.name.text, pos = x.getStart(ast.sf);
          if ((name === 'set' || name === 'add') && sets[m] === undefined) sets[m] = pos;
          if ((name === 'has' || name === 'get') && reads[m] === undefined) reads[m] = pos;
        }
      });
      for (const m of Object.keys(sets)) if (reads[m] !== undefined && sets[m]! < reads[m]!) {
        const ln = lineOf(ast, n);
        out.push({ rule: 'map-write-before-read', kind: 'static', category: 'hash-map operations', confidence: 'possible', symptom: `In the loop on line ${ln}, "${m}" is written before it is read.`, evidence: [...ev, `line ${ln}`], hint: `Should the lookup in ${m} see the element you are processing right now, or only the earlier ones?`, detail: 'Storing the current element first lets it match itself, or hides "already seen" information. If the problem is about earlier elements, read first and write after.', line: ln, tests: idx });
      }
    }
  });
  return out;
}

const recursion: Rule = ({ ast, fns, failed, run }) => {
  if (!failed.length && run.status !== 'RUNTIME_ERROR') return [];
  const out: Finding[] = [];
  for (const fnc of fns) {
    if (fnc.selfCalls > 0 && fnc.node.body && !hasBranch(fnc.node.body)) {
      const ln = lineOf(ast, fnc.node);
      out.push({ rule: 'no-base-case', kind: 'static', category: 'recursion', confidence: 'likely', symptom: `${fnc.name} (line ${ln}) calls itself but contains no if / condition: there is no base case.`, evidence: [`line ${ln}`], hint: 'For which input should this function stop calling itself — and what should it return then?', detail: 'Every recursive function needs (1) a base case that returns directly and (2) a recursive case that moves toward it. Write the base case first.', line: ln, tests: failed.map((r) => r.index) });
    }
  }
  return out;
};

const RULES: Rule[] = [infrastructure, syntax, runtime, performance, wrongAnswer, recursion];
const ORDER: Record<string, number> = { certain: 0, likely: 1, possible: 2 };

export function diagnose(input: DiagnoseInput): Finding[] {
  const { run } = input;
  if (run.status === 'ACCEPTED') return [];
  let ast: Ast;
  try { ast = parse(input.code); } catch { ast = parse(''); }
  const ctx: Ctx = { ...input, ast, failed: run.results.filter(isFail), passed: run.results.filter((r) => r.status === 'passed'), fns: functions(ast) };
  const all: Finding[] = [];
  for (const rule of RULES) { try { all.push(...rule(ctx)); } catch { /* a faulty rule must never hide the others */ } }
  const seen = new Set<string>();
  return all.filter((f) => (seen.has(f.rule) ? false : (seen.add(f.rule), true)))
    .sort((a, b) => Number(b.kind === 'infrastructure') - Number(a.kind === 'infrastructure') || ORDER[a.confidence]! - ORDER[b.confidence]!)
    .slice(0, 6);
}
