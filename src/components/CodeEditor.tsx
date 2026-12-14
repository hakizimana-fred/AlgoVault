import { useEffect, useRef } from 'react';
import { initVimMode, VimMode } from 'monaco-vim';
import { monaco } from '../lib/monaco.ts';
import type { Diagnostic, Language } from '../../shared/types.ts';
import type { Settings } from '../lib/api.ts';

const EXT: Record<Language, string> = { typescript: 'ts', javascript: 'js', python: 'py' };

export interface EditorHandlers { onChange: (v: string) => void; onRun: () => void; onSubmit: () => void; onSave: () => void }
interface Props extends EditorHandlers {
  modelKey: string; language: Language; value: string; settings: Settings; markers: Diagnostic[];
}

export function CodeEditor({ modelKey, language, value, settings, markers, ...handlers }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const h = useRef(handlers);
  h.current = handlers;
  const applying = useRef(false);
  const status = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const ed = monaco.editor.create(host.current!, {
      model: null, automaticLayout: true, scrollBeyondLastLine: false, renderLineHighlight: 'line', fontFamily: 'ui-monospace, "Ubuntu Mono", "DejaVu Sans Mono", monospace',
      padding: { top: 8 }, smoothScrolling: false, cursorBlinking: 'solid', ariaLabel: 'Code editor',
    });
    editor.current = ed;
    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => h.current.onRun());
    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Enter, () => h.current.onSubmit());
    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => h.current.onSave());
    ed.onDidChangeModelContent(() => { if (!applying.current) h.current.onChange(ed.getValue()); });
    return () => { ed.getModel()?.dispose(); ed.dispose(); editor.current = null; };
  }, []);

  // switch model when problem/language changes
  useEffect(() => {
    const ed = editor.current!;
    const uri = monaco.Uri.parse(`file:///${modelKey}.${EXT[language]}`);
    let model = monaco.editor.getModel(uri);
    if (!model) model = monaco.editor.createModel(value, language, uri);
    applying.current = true;
    if (model.getValue() !== value) model.setValue(value);
    applying.current = false;
    ed.setModel(model);
    return () => { /* models are kept so undo history survives tab switches; disposed on unmount of the editor */ };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelKey, language]);

  // external value change (e.g. loading a past submission)
  useEffect(() => {
    const ed = editor.current; const m = ed?.getModel();
    if (m && m.getValue() !== value) { applying.current = true; ed!.executeEdits('external', [{ range: m.getFullModelRange(), text: value }]); applying.current = false; }
  }, [value]);

  useEffect(() => {
    monaco.editor.setTheme(settings.theme === 'light' ? 'av-light' : 'av-dark');
    const tabSize = language === 'python' ? 4 : settings.tabSize; // PEP 8
    editor.current?.updateOptions({ fontSize: settings.fontSize, tabSize, wordWrap: settings.wordWrap ? 'on' : 'off', minimap: { enabled: settings.minimap } });
    editor.current?.getModel()?.updateOptions({ tabSize, insertSpaces: true });
  }, [settings, modelKey, language]);

  useEffect(() => {
    const ed = editor.current;
    if (!ed || !settings.vimMode) return;
    (VimMode as unknown as { Vim: { map(lhs: string, rhs: string, ctx: string): void } }).Vim.map('jk', '<Esc>', 'insert');
    const vim = initVimMode(ed, status.current);
    return () => { vim.dispose(); if (status.current) status.current.textContent = ''; };
  }, [settings.vimMode]);

  useEffect(() => {
    const m = editor.current?.getModel();
    if (!m) return;
    monaco.editor.setModelMarkers(m, 'algovault', markers.map((d) => ({
      severity: d.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
      startLineNumber: d.line, startColumn: d.column, endLineNumber: d.line, endColumn: d.column + 1, message: d.message,
    })));
  }, [markers, modelKey, language]);

  return (
    <div className="flex h-full w-full flex-col">
      <div ref={host} className="min-h-0 flex-1" data-testid="code-editor" />
      <div ref={status} className={`px-2 font-mono text-xs text-muted ${settings.vimMode ? '' : 'hidden'}`} data-testid="vim-status" />
    </div>
  );
}
