import ts from 'typescript';
import type { Diagnostic } from '../../shared/types.ts';

/**
 * Execution-trace instrumentation.
 *
 * The learner's own source is rewritten (as a TypeScript AST transform, so line numbers stay those of the editor) so that
 * running it inside the sandbox records what really happened:
 *   __t(line, scope)           before every statement: a snapshot of the variables visible at that point
 *   __enter(name, line, scope) on function entry (arguments)
 *   __ret(value, line, scope)  wraps `return <expr>`: records the value actually returned
 *   __exit()                   in a `finally`: marks the end of the call (also on exceptions)
 * `scope` is an array of [name, () => value] pairs; the thunks are evaluated by the harness inside try/catch, so a
 * variable still in its temporal dead zone simply shows as unavailable.
 */

const f = ts.factory;

const OPTIONS: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, removeComments: false };

function bindingNames(name: ts.BindingName, out: string[]): void {
  if (ts.isIdentifier(name)) out.push(name.text);
  else for (const el of name.elements) if (!ts.isOmittedExpression(el)) bindingNames(el.name, out);
}

function declsOf(list: ts.VariableDeclarationList, out: string[]): void {
  for (const d of list.declarations) bindingNames(d.name, out);
}

function isFunctionLike(n: ts.Node): n is ts.FunctionLikeDeclaration {
  return ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n) || ts.isConstructorDeclaration(n) || ts.isGetAccessor(n) || ts.isSetAccessor(n);
}

/** Names visible at `node`, innermost first (so an inner variable shadows an outer one of the same name). */
export function visibleNames(node: ts.Node): string[] {
  const names: string[] = [];
  for (let p: ts.Node | undefined = node.parent; p; p = p.parent) {
    if (ts.isBlock(p) || ts.isSourceFile(p) || ts.isCaseClause(p) || ts.isDefaultClause(p) || ts.isModuleBlock(p)) {
      for (const s of p.statements) if (ts.isVariableStatement(s)) declsOf(s.declarationList, names);
    } else if (ts.isForStatement(p)) {
      if (p.initializer && ts.isVariableDeclarationList(p.initializer)) declsOf(p.initializer, names);
    } else if (ts.isForOfStatement(p) || ts.isForInStatement(p)) {
      if (ts.isVariableDeclarationList(p.initializer)) declsOf(p.initializer, names);
    } else if (ts.isCatchClause(p)) {
      if (p.variableDeclaration) bindingNames(p.variableDeclaration.name, names);
    } else if (isFunctionLike(p)) {
      for (const prm of p.parameters) bindingNames(prm.name, names);
    }
  }
  return [...new Set(names)].filter((n) => n !== 'arguments' && n !== 'undefined');
}

const scopeExpr = (names: string[]): ts.Expression =>
  f.createArrayLiteralExpression(names.map((n) =>
    f.createArrayLiteralExpression([f.createStringLiteral(n), f.createArrowFunction(undefined, undefined, [], undefined, f.createToken(ts.SyntaxKind.EqualsGreaterThanToken), f.createIdentifier(n))])));

const call = (fn: string, args: ts.Expression[]): ts.Expression => f.createCallExpression(f.createIdentifier(fn), undefined, args);
const num = (n: number): ts.Expression => f.createNumericLiteral(n);

const SKIP = (s: ts.Statement): boolean =>
  ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s) || ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s) || ts.isEnumDeclaration(s) ||
  ts.isImportDeclaration(s) || ts.isExportDeclaration(s) || ts.isModuleDeclaration(s) || ts.isEmptyStatement(s) || ts.isBlock(s);

export function instrumentTransformer(sf: ts.SourceFile): ts.TransformerFactory<ts.SourceFile> {
  const lineOf = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  return (ctx) => {
    const nameOf = (fn: ts.FunctionLikeDeclaration): string => {
      if (ts.isConstructorDeclaration(fn)) return 'constructor';
      if (fn.name && (ts.isIdentifier(fn.name) || ts.isStringLiteral(fn.name))) return fn.name.text;
      const p = fn.parent;
      if (p && ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
      if (p && ts.isPropertyAssignment(p) && ts.isIdentifier(p.name)) return p.name.text;
      return '(anonymous)';
    };

    /** Make a loop/if body a block so statements inside it can be probed. */
    const asBlock = (s: ts.Statement): ts.Block => (ts.isBlock(s) ? s : f.createBlock([s], true));

    const visit = (node: ts.Node): ts.Node => {
      // `return expr` -> `return __ret(expr, line, scope)`
      if (ts.isReturnStatement(node)) {
        const names = visibleNames(node);
        const expr = node.expression ? (ts.visitNode(node.expression, visit) as ts.Expression) : f.createIdentifier('undefined');
        return f.createReturnStatement(call('__ret', [expr, num(lineOf(node)), scopeExpr(names)]));
      }
      if (isFunctionLike(node) && node.body) {
        const fn = node;
        const fnBody = node.body;
        const names = [...new Set(fn.parameters.flatMap((p) => { const o: string[] = []; bindingNames(p.name, o); return o; }))];
        const line = lineOf(fn);
        const visitedParams = fn.parameters; // parameters are not rewritten
        let bodyStatements: readonly ts.Statement[];
        if (ts.isBlock(fnBody)) bodyStatements = (ts.visitNode(fnBody, visit) as ts.Block).statements;
        else bodyStatements = [f.createReturnStatement(call('__ret', [ts.visitNode(fnBody, visit) as ts.Expression, num(lineOf(fnBody)), scopeExpr(visibleNames(fnBody))]))];
        const enter = f.createExpressionStatement(call('__enter', [f.createStringLiteral(nameOf(fn)), num(line), scopeExpr(names)]));
        const guarded = f.createTryStatement(f.createBlock([...bodyStatements], true), undefined, f.createBlock([f.createExpressionStatement(call('__exit', []))], true));
        const newBody = f.createBlock([enter, guarded], true);
        let out: ts.Node;
        if (ts.isFunctionDeclaration(fn)) out = f.updateFunctionDeclaration(fn, fn.modifiers, fn.asteriskToken, fn.name, fn.typeParameters, visitedParams, fn.type, newBody);
        else if (ts.isFunctionExpression(fn)) out = f.updateFunctionExpression(fn, fn.modifiers, fn.asteriskToken, fn.name, fn.typeParameters, visitedParams, fn.type, newBody);
        else if (ts.isArrowFunction(fn)) out = f.updateArrowFunction(fn, fn.modifiers, fn.typeParameters, visitedParams, fn.type, fn.equalsGreaterThanToken, newBody);
        else if (ts.isMethodDeclaration(fn)) out = f.updateMethodDeclaration(fn, fn.modifiers, fn.asteriskToken, fn.name, fn.questionToken, fn.typeParameters, visitedParams, fn.type, newBody);
        else if (ts.isConstructorDeclaration(fn)) {
          // `super(...)` must run before `this` is touched; skip tracing of derived-class constructors.
          out = fn;
        } else out = fn;
        return out;
      }
      if (ts.isBlock(node) || ts.isSourceFile(node) || ts.isCaseClause(node) || ts.isDefaultClause(node)) {
        const stmts = node.statements;
        const rebuilt: ts.Statement[] = [];
        for (const s of stmts) {
          const visited = ts.visitNode(s, visit) as ts.Statement;
          if (!SKIP(s)) rebuilt.push(f.createExpressionStatement(call('__t', [num(lineOf(s)), scopeExpr(visibleNames(s))])));
          rebuilt.push(visited);
        }
        if (ts.isBlock(node)) return f.updateBlock(node, rebuilt);
        if (ts.isSourceFile(node)) return f.updateSourceFile(node, rebuilt);
        if (ts.isCaseClause(node)) return f.updateCaseClause(node, node.expression, rebuilt);
        return f.updateDefaultClause(node, rebuilt);
      }
      // loop / if bodies that are single statements become blocks so they get probes
      if (ts.isForStatement(node)) return f.updateForStatement(node, node.initializer && (ts.visitNode(node.initializer, visit) as ts.ForInitializer), node.condition && (ts.visitNode(node.condition, visit) as ts.Expression), node.incrementor && (ts.visitNode(node.incrementor, visit) as ts.Expression), ts.visitNode(asBlock(node.statement), visit) as ts.Statement);
      if (ts.isWhileStatement(node)) return f.updateWhileStatement(node, ts.visitNode(node.expression, visit) as ts.Expression, ts.visitNode(asBlock(node.statement), visit) as ts.Statement);
      if (ts.isDoStatement(node)) return f.updateDoStatement(node, ts.visitNode(asBlock(node.statement), visit) as ts.Statement, ts.visitNode(node.expression, visit) as ts.Expression);
      if (ts.isForOfStatement(node)) return f.updateForOfStatement(node, node.awaitModifier, ts.visitNode(node.initializer, visit) as ts.ForInitializer, ts.visitNode(node.expression, visit) as ts.Expression, ts.visitNode(asBlock(node.statement), visit) as ts.Statement);
      if (ts.isForInStatement(node)) return f.updateForInStatement(node, ts.visitNode(node.initializer, visit) as ts.ForInitializer, ts.visitNode(node.expression, visit) as ts.Expression, ts.visitNode(asBlock(node.statement), visit) as ts.Statement);
      if (ts.isIfStatement(node)) {
        return f.updateIfStatement(node, ts.visitNode(node.expression, visit) as ts.Expression, ts.visitNode(asBlock(node.thenStatement), visit) as ts.Statement,
          node.elseStatement && (ts.isIfStatement(node.elseStatement) ? (ts.visitNode(node.elseStatement, visit) as ts.Statement) : (ts.visitNode(asBlock(node.elseStatement), visit) as ts.Statement)));
      }
      return ts.visitEachChild(node, visit, ctx);
    };
    return (file) => ts.visitNode(file, visit) as ts.SourceFile;
  };
}

export interface InstrumentOutput { js: string; diagnostics: Diagnostic[]; failed: boolean }

/** Rewrites and transpiles. The source line of every probe equals the editor line. */
export function instrument(source: string): InstrumentOutput {
  const sf = ts.createSourceFile('solution.ts', source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  const syntax = (sf as unknown as { parseDiagnostics?: ts.Diagnostic[] }).parseDiagnostics ?? [];
  if (syntax.length) {
    return { js: '', failed: true, diagnostics: syntax.map((d) => { const p = d.start !== undefined ? sf.getLineAndCharacterOfPosition(d.start) : { line: 0, character: 0 }; return { severity: 'error' as const, line: p.line + 1, column: p.character + 1, message: ts.flattenDiagnosticMessageText(d.messageText, '\n'), code: d.code }; }) };
  }
  const out = ts.transpileModule(source, { compilerOptions: OPTIONS, fileName: 'solution.ts', transformers: { before: [instrumentTransformer(sf)] } });
  return { js: out.outputText, diagnostics: [], failed: false };
}
