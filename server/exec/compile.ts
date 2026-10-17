import ts from 'typescript';
import type { Diagnostic } from '../../shared/types.ts';

export interface CompileOutput {
  js: string;
  diagnostics: Diagnostic[];
  /** true when the code could not be turned into JavaScript (syntax errors) */
  failed: boolean;
}

/** Declarations for the helper classes the harness provides, so the type checker knows about them. */
const PRELUDE = `
declare const console: { log(...data: any[]): void; info(...data: any[]): void; debug(...data: any[]): void; warn(...data: any[]): void; error(...data: any[]): void; table(data: any): void; dir(data: any): void };
declare class ListNode { val: number; next: ListNode | null; constructor(val?: number, next?: ListNode | null); }
declare class TreeNode { val: number; left: TreeNode | null; right: TreeNode | null; constructor(val?: number, left?: TreeNode | null, right?: TreeNode | null); }
`;
const USER_FILE = '/virtual/solution.ts';
const PRELUDE_FILE = '/virtual/prelude.d.ts';

const OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.CommonJS,
  strict: true,
  noEmitOnError: false,
  lib: ['lib.es2023.d.ts'],
  types: [],
  skipLibCheck: true,
  removeComments: false,
};

let userText = '';
let version = 0;
let service: ts.LanguageService | undefined;

function getService(): ts.LanguageService {
  if (service) return service;
  const host: ts.LanguageServiceHost = {
    getCompilationSettings: () => OPTIONS,
    getScriptFileNames: () => [USER_FILE, PRELUDE_FILE],
    getScriptVersion: (f) => (f === USER_FILE ? String(version) : '1'),
    getScriptSnapshot: (f) => {
      if (f === USER_FILE) return ts.ScriptSnapshot.fromString(userText);
      if (f === PRELUDE_FILE) return ts.ScriptSnapshot.fromString(PRELUDE);
      const text = ts.sys.readFile(f);
      return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text);
    },
    getCurrentDirectory: () => '/virtual',
    getDefaultLibFileName: (o) => ts.getDefaultLibFilePath(o),
    fileExists: (f) => f === USER_FILE || f === PRELUDE_FILE || ts.sys.fileExists(f),
    readFile: (f) => ts.sys.readFile(f),
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
  };
  service = ts.createLanguageService(host, ts.createDocumentRegistry());
  return service;
}

function convert(d: ts.Diagnostic, sf: ts.SourceFile | undefined, severity: Diagnostic['severity']): Diagnostic {
  let line = 1;
  let column = 1;
  if (d.file && d.start !== undefined) {
    const p = d.file.getLineAndCharacterOfPosition(d.start);
    line = p.line + 1;
    column = p.character + 1;
  } else if (sf) {
    line = 1;
  }
  return { severity, line, column, message: ts.flattenDiagnosticMessageText(d.messageText, '\n'), code: d.code };
}

/** Wrapped in `export {}` for type checking only so the user's declarations may shadow the prelude. */
export function compileTypeScript(source: string, opts: { typeCheck?: boolean } = {}): CompileOutput {
  const typeCheck = opts.typeCheck !== false;
  const diagnostics: Diagnostic[] = [];
  const out = ts.transpileModule(source, {
    compilerOptions: OPTIONS,
    reportDiagnostics: true,
    fileName: 'solution.ts',
  });
  const syntax = (out.diagnostics ?? []).map((d) => convert(d, undefined, 'error'));
  diagnostics.push(...syntax);
  if (syntax.length) return { js: '', diagnostics, failed: true };

  if (typeCheck) {
    try {
      userText = source + '\nexport {};\n';
      version++;
      const svc = getService();
      const sem = svc.getSemanticDiagnostics(USER_FILE);
      for (const d of sem) diagnostics.push(convert(d, undefined, d.category === ts.DiagnosticCategory.Error ? 'error' : 'warning'));
    } catch (e) {
      diagnostics.push({ severity: 'warning', line: 1, column: 1, message: `Type checker unavailable: ${(e as Error).message}` });
    }
  }
  return { js: out.outputText, diagnostics, failed: false };
}

/** JavaScript passes through; syntax is validated by the sandboxed harness itself. */
export function compileJavaScript(source: string): CompileOutput {
  return { js: source, diagnostics: [], failed: false };
}
