// Monaco is bundled locally by Vite (no CDN). Only the editor and TypeScript/JavaScript workers are registered.
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker.js?worker';

(self as unknown as { MonacoEnvironment: monaco.Environment }).MonacoEnvironment = {
  getWorker: (_id, label) => (label === 'typescript' || label === 'javascript' ? new TsWorker() : new EditorWorker()),
};

const HELPERS = `
declare const console: { log(...data: any[]): void; info(...data: any[]): void; debug(...data: any[]): void; warn(...data: any[]): void; error(...data: any[]): void; table(data: any): void; dir(data: any): void };
declare class ListNode { val: number; next: ListNode | null; constructor(val?: number, next?: ListNode | null); }
declare class TreeNode { val: number; left: TreeNode | null; right: TreeNode | null; constructor(val?: number, left?: TreeNode | null, right?: TreeNode | null); }
`;

const ts = monaco.typescript;
for (const d of [ts.typescriptDefaults, ts.javascriptDefaults]) {
  d.setCompilerOptions({
    target: ts.ScriptTarget.ES2020, lib: ["es2020"], strict: true, noEmit: true, allowNonTsExtensions: true,
    // Treat every file as a module so a user-declared `class ListNode` shadows the provided one instead of clashing.
    moduleDetection: 3,
  } as monaco.typescript.CompilerOptions);
  d.addExtraLib(HELPERS, 'file:///algovault-helpers.d.ts');
  d.setEagerModelSync(true);
}
ts.javascriptDefaults.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });

function cssVar(name: string): string { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
export function defineThemes(): void {
  monaco.editor.defineTheme('av-dark', {
    base: 'vs-dark', inherit: true, rules: [],
    colors: { 'editor.background': '#0e1015', 'editorGutter.background': '#0e1015', 'editor.lineHighlightBackground': '#161a22', 'editorLineNumber.foreground': '#4d5566', 'editorLineNumber.activeForeground': '#9098a8' },
  });
  monaco.editor.defineTheme('av-light', {
    base: 'vs', inherit: true, rules: [],
    colors: { 'editor.background': '#ffffff', 'editor.lineHighlightBackground': '#f1f3f7', 'editorLineNumber.foreground': '#8a93a5' },
  });
}
defineThemes();
export { monaco, cssVar };
