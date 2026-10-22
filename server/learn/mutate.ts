import ts from 'typescript';

/**
 * Controlled bug injection for "find and fix the defect" challenges. Candidates are enumerated from the AST of a
 * known-correct implementation; whether a candidate really introduces a bug is decided by running it against the
 * challenge's tests (see challenges.ts), never assumed.
 */
export type MutationCategory = 'loop boundary' | 'comparison' | 'off-by-one' | 'initial value' | 'missing guard / base case' | 'state update' | 'logic operator';

export interface Mutation {
  category: MutationCategory; line: number; start: number; end: number; original: string; replacement: string;
  /** what changed, for the reveal after the learner has tried */
  description: string;
}

const lineOf = (sf: ts.SourceFile, pos: number) => sf.getLineAndCharacterOfPosition(pos).line + 1;
const walk = (n: ts.Node, f: (n: ts.Node) => void) => { f(n); ts.forEachChild(n, (c) => walk(c, f)); };

function inLoopCondition(n: ts.Node): boolean {
  for (let p: ts.Node | undefined = n.parent, child: ts.Node = n; p; child = p, p = p.parent) {
    if (ts.isForStatement(p) && p.condition === child) return true;
    if ((ts.isWhileStatement(p) || ts.isDoStatement(p)) && p.expression === child) return true;
    if (ts.isBlock(p) || ts.isSourceFile(p)) return false;
  }
  return false;
}

const CMP: Partial<Record<ts.SyntaxKind, { to: ts.SyntaxKind; text: string }[]>> = {
  [ts.SyntaxKind.LessThanToken]: [{ to: ts.SyntaxKind.LessThanEqualsToken, text: '<=' }, { to: ts.SyntaxKind.GreaterThanToken, text: '>' }],
  [ts.SyntaxKind.LessThanEqualsToken]: [{ to: ts.SyntaxKind.LessThanToken, text: '<' }],
  [ts.SyntaxKind.GreaterThanToken]: [{ to: ts.SyntaxKind.GreaterThanEqualsToken, text: '>=' }, { to: ts.SyntaxKind.LessThanToken, text: '<' }],
  [ts.SyntaxKind.GreaterThanEqualsToken]: [{ to: ts.SyntaxKind.GreaterThanToken, text: '>' }],
  [ts.SyntaxKind.EqualsEqualsEqualsToken]: [{ to: ts.SyntaxKind.ExclamationEqualsEqualsToken, text: '!==' }],
};

export function mutationCandidates(source: string): Mutation[] {
  const sf = ts.createSourceFile('ref.ts', source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const out: Mutation[] = [];
  const add = (m: Omit<Mutation, 'line'>, at: number) => out.push({ ...m, line: lineOf(sf, at) });
  walk(sf, (n) => {
    if (ts.isBinaryExpression(n)) {
      const op = n.operatorToken; const k = op.kind;
      for (const t of CMP[k] ?? []) {
        const loop = inLoopCondition(n); const orig = op.getText(sf);
        add({ category: loop ? 'loop boundary' : 'comparison', start: op.getStart(sf), end: op.getEnd(), original: orig, replacement: t.text, description: `\`${orig}\` was changed to \`${t.text}\`${loop ? ' in a loop condition' : ''}` }, op.getStart(sf));
      }
      if ((k === ts.SyntaxKind.PlusToken || k === ts.SyntaxKind.MinusToken) && ts.isNumericLiteral(n.right) && n.right.text === '1') {
        for (const r of ['0', '2']) add({ category: 'off-by-one', start: n.right.getStart(sf), end: n.right.getEnd(), original: '1', replacement: r, description: `the \`${k === ts.SyntaxKind.PlusToken ? '+' : '-'} 1\` in \`${n.getText(sf)}\` became \`${k === ts.SyntaxKind.PlusToken ? '+' : '-'} ${r}\`` }, n.right.getStart(sf));
      }
      if (k === ts.SyntaxKind.AmpersandAmpersandToken || k === ts.SyntaxKind.BarBarToken) {
        const to = k === ts.SyntaxKind.AmpersandAmpersandToken ? '||' : '&&';
        add({ category: 'logic operator', start: op.getStart(sf), end: op.getEnd(), original: op.getText(sf), replacement: to, description: `\`${op.getText(sf)}\` was changed to \`${to}\`` }, op.getStart(sf));
      }
      if (k === ts.SyntaxKind.PlusEqualsToken || k === ts.SyntaxKind.MinusEqualsToken) {
        const to = k === ts.SyntaxKind.PlusEqualsToken ? '-=' : '+=';
        add({ category: 'state update', start: op.getStart(sf), end: op.getEnd(), original: op.getText(sf), replacement: to, description: `\`${op.getText(sf)}\` was changed to \`${to}\` in \`${n.getText(sf).split('\n')[0]}\`` }, op.getStart(sf));
      }
    }
    if ((ts.isPostfixUnaryExpression(n) || ts.isPrefixUnaryExpression(n)) && (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken)) {
      const isInc = n.operator === ts.SyntaxKind.PlusPlusToken; const text = n.getText(sf); const name = (n.operand as ts.Node).getText(sf);
      const inForHeader = ts.isForStatement(n.parent) && n.parent.incrementor === n;
      if (!inForHeader) add({ category: 'state update', start: n.getStart(sf), end: n.getEnd(), original: text, replacement: isInc ? `${name}--` : `${name}++`, description: `\`${text}\` was changed to \`${isInc ? `${name}--` : `${name}++`}\`` }, n.getStart(sf));
    }
    if (ts.isVariableDeclaration(n) && n.initializer && ts.isIdentifier(n.name)) {
      const ini = n.initializer; const t = ini.getText(sf);
      const repl = t === '0' ? '1' : t === '1' ? '0' : undefined;
      if (repl !== undefined) add({ category: 'initial value', start: ini.getStart(sf), end: ini.getEnd(), original: t, replacement: repl, description: `\`${n.name.text}\` starts at \`${repl}\` instead of \`${t}\`` }, ini.getStart(sf));
    }
    // a guard at the very start of a function: `if (...) return ...;` (a base case / empty-input check)
    if (ts.isIfStatement(n) && !n.elseStatement && ts.isBlock(n.parent) && n.parent.statements[0] === n && n.parent.parent && ts.isFunctionLike(n.parent.parent)) {
      const t = n.thenStatement; const returns = ts.isReturnStatement(t) || (ts.isBlock(t) && t.statements.length === 1 && ts.isReturnStatement(t.statements[0]!));
      if (returns) add({ category: 'missing guard / base case', start: n.getStart(sf), end: n.getEnd(), original: n.getText(sf), replacement: '', description: `the guard \`${n.getText(sf).split('\n')[0]}\` was removed` }, n.getStart(sf));
    }
  });
  return out;
}

export function applyMutation(source: string, m: Mutation): string { return source.slice(0, m.start) + m.replacement + source.slice(m.end); }

/** Does the mutated text still parse? (Mutations are textual, so this is checked rather than assumed.) */
export function parses(source: string): boolean {
  const out = ts.transpileModule(source, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2022 } });
  return !(out.diagnostics ?? []).some((d) => d.category === ts.DiagnosticCategory.Error);
}

/** Deterministic shuffle so the same seed always proposes candidates in the same order. */
export function orderCandidates(c: Mutation[], seed: number): Mutation[] {
  let s = (seed ^ 0x9e3779b9) >>> 0; const r = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const a = [...c]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; } return a;
}
