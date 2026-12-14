import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LANGUAGES, LANGUAGE_LABEL, LANGUAGE_SHORT, type Language, type RunResult } from '../../shared/types.ts';
import { api, fmtDate, type ProblemDetail, type ReviewRow, type Settings, type SubmissionSummary } from '../lib/api.ts';
import { go, problemLink } from '../lib/useRoute.ts';
import { CodeEditor } from '../components/CodeEditor.tsx';
import { Panels } from '../components/Splitter.tsx';
import { ResultsPanel } from '../components/ResultsPanel.tsx';
import { ConsoleDock } from '../components/ConsoleDock.tsx';
import { JournalPanel } from '../components/JournalPanel.tsx';
import { CoachPanel } from '../components/CoachPanel.tsx';
import { MentorPanel } from '../features/ai-mentor/components/MentorPanel.tsx';
import { TracePanel } from '../components/TracePanel.tsx';
import type { Finding } from '../../shared/types.ts';
import { DescriptionPanel, HintsPanel, HistoryPanel, NotesPanel, TestsPanel } from '../components/Panels.tsx';

function useNarrow(): boolean {
  const [n, setN] = useState(() => window.matchMedia('(max-width: 899px)').matches);
  useEffect(() => { const m = window.matchMedia('(max-width: 899px)'); const f = () => setN(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return n;
}

/** Counts only time the window is focused and the user has recently interacted. */
function useActiveTimer(problemId: number): void {
  useEffect(() => {
    let last = Date.now(); let acc = 0;
    const touch = () => { last = Date.now(); };
    const evs = ['keydown', 'pointerdown', 'pointermove', 'wheel'] as const;
    evs.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const tick = window.setInterval(() => {
      if (document.visibilityState === 'visible' && document.hasFocus() && Date.now() - last < 60_000) acc += 5;
      if (acc >= 15) { const s = acc; acc = 0; void api.time(problemId, s).catch(() => { acc += s; }); }
    }, 5000);
    return () => { evs.forEach((e) => window.removeEventListener(e, touch)); window.clearInterval(tick); if (acc > 0) void api.time(problemId, acc).catch(() => {}); };
  }, [problemId]);
}

type Content = NonNullable<ProblemDetail['content']>;
const starterFor = (c: Content, l: Language): string => (l === 'typescript' ? c.starter : l === 'python' ? c.starterPy : c.starterJs);

type RightTab = 'results' | 'visualize' | 'tests' | 'history' | 'notes' | 'journal' | 'mentor';
type LeftTab = 'problem' | 'coach' | 'hints';

export function Workspace({ id, mode, settings }: { id: number; mode: 'practice' | 'review'; settings: Settings }) {
  const [d, setD] = useState<ProblemDetail | null>(null);
  const [error, setError] = useState('');
  const [language, setLanguage] = useState<Language>(settings.defaultLanguage);
  const [code, setCode] = useState('');
  const [loadedKey, setLoadedKey] = useState('');
  const [leftTab, setLeftTab] = useState<LeftTab>('problem');
  const [rightTab, setRightTab] = useState<RightTab>('results');
  const [mobileTab, setMobileTab] = useState<'problem' | 'code' | 'results'>('code');
  const [revealed, setRevealed] = useState(0);
  const [usedHints, setUsedHints] = useState(false);
  const [running, setRunning] = useState<'run' | 'submit' | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const [resultKind, setResultKind] = useState<'run' | 'submit' | null>(null);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [journalKey, setJournalKey] = useState(0);
  const [history, setHistory] = useState<SubmissionSummary[]>([]);
  const [save, setSave] = useState<{ state: 'saved' | 'dirty' | 'error'; at?: string }>({ state: 'saved' });
  const [review, setReview] = useState<ReviewRow | null>(null);
  const [rated, setRated] = useState<string | null>(null);
  const [consoleOpen, setConsoleOpen] = useState(() => localStorage.getItem('av.console.open') !== '0');
  const [consoleCleared, setConsoleCleared] = useState(false);
  const [prevSolution, setPrevSolution] = useState<string | null>(null);
  const [mentorFocus, setMentorFocus] = useState<{ mode: 'hint'; key: number } | undefined>();
  const [mentorSeen, setMentorSeen] = useState(false);
  const [traceReq, setTraceReq] = useState<{ index: number; key: number } | undefined>();
  const narrow = useNarrow();
  const timer = useRef(0);
  const latest = useRef({ code, language });
  latest.current = { code, language };
  const dirty = useRef(false);
  useActiveTimer(id);
  useEffect(() => { if (rightTab === 'mentor') setMentorSeen(true); }, [rightTab]);

  const flush = useCallback(async (keepalive = false) => {
    if (!dirty.current) return;
    const { code: c, language: l } = latest.current;
    dirty.current = false;
    try { const r = await api.saveDraft(id, l, mode, c, keepalive); setSave({ state: 'saved', at: r.savedAt }); } catch { dirty.current = true; setSave({ state: 'error' }); }
  }, [id, mode]);

  const loadHistory = useCallback(() => { void api.submissions(id, mode === 'review' ? 'review' : undefined).then(setHistory).catch(() => {}); }, [id, mode]);

  // load problem
  useEffect(() => {
    let dead = false;
    setD(null); setError(''); setResult(null); setFindings([]); setResultKind(null); setRevealed(0); setUsedHints(false); setRated(null); setPrevSolution(null); setReview(null); dirty.current = false;
    api.problem(id).then((x) => {
      if (dead) return;
      setD(x); setReview(x.review);
      const mine = x.drafts.filter((dr) => dr.mode === mode).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      const pref = mine.find((dr) => dr.language === settings.defaultLanguage) ?? mine[0];
      const lang = pref?.language ?? settings.defaultLanguage;
      setLanguage(lang);
      setCode(pref ? pref.code : x.content ? starterFor(x.content, lang) : '// No local test suite for this problem yet.\n');
      setLoadedKey(`${id}-${mode}-${lang}`);
      if (pref) setSave({ state: 'saved', at: pref.updatedAt });
    }).catch((e: Error) => { if (!dead) setError(e.message); });
    loadHistory();
    return () => { dead = true; };
  }, [id, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onHide = () => void flush(true);
    window.addEventListener('beforeunload', onHide); window.addEventListener('blur', onHide);
    return () => { window.removeEventListener('beforeunload', onHide); window.removeEventListener('blur', onHide); void flush(true); };
  }, [flush]);

  const onChange = (v: string) => {
    setCode(v); latest.current.code = v; dirty.current = true; setSave({ state: 'dirty' });
    window.clearTimeout(timer.current); timer.current = window.setTimeout(() => void flush(), 500);
  };

  const switchLanguage = async (lang: Language) => {
    if (!d?.content || lang === language) return;
    window.clearTimeout(timer.current); await flush();
    const stored = d.drafts.find((dr) => dr.language === lang && dr.mode === mode);
    const fresh = await api.problem(id).catch(() => d);
    setD(fresh);
    const draft = fresh.drafts.find((dr) => dr.language === lang && dr.mode === mode) ?? stored;
    setLanguage(lang); latest.current.language = lang;
    const next = draft ? draft.code : starterFor(d.content, lang);
    setCode(next); latest.current.code = next; setLoadedKey(`${id}-${mode}-${lang}`);
  };

  const execute = async (kind: 'run' | 'submit', extra: { indices?: number[]; custom?: { input: unknown }[] } = {}) => {
    if (!d?.content || running) return;
    window.clearTimeout(timer.current);
    setConsoleCleared(false);
    setRunning(kind); setRightTab('results'); setMobileTab('results'); setRated(null);
    try {
      const { code: c, language: l } = latest.current;
      dirty.current = false;
      if (kind === 'run') {
        const r = await api.run(id, { language: l, code: c, mode, usedHints, ...extra });
        setResult(r.result); setFindings(r.findings ?? []);
      } else {
        const r = await api.submit(id, { language: l, code: c, mode, usedHints });
        setResult(r.result); setFindings(r.findings ?? []);
        if (r.review) setReview(r.review);
        const fresh = await api.problem(id); setD(fresh);
      }
      setResultKind(kind); setSave({ state: 'saved', at: new Date().toISOString() }); loadHistory(); setJournalKey((k) => k + 1);
    } catch (e) {
      setResult({ status: 'INTERNAL_ERROR', passed: 0, total: 0, results: [], diagnostics: [], wallMs: 0, isolation: '', message: (e as Error).message });
      setResultKind(kind);
    } finally { setRunning(null); }
  };
  const exec = useRef(execute); exec.current = execute;

  const loadSubmission = async (sid: number) => {
    const s = await api.submission(sid);
    if (!window.confirm('Replace the editor contents with this submission? (Your current code is saved as a draft first.)')) return;
    await flush();
    setLanguage(s.language as Language); latest.current.language = s.language as Language; setCode(s.code); latest.current.code = s.code; dirty.current = true;
    setLoadedKey(`${id}-${mode}-${s.language}`); void flush();
  };

  const showPrevious = async () => {
    const subs = await api.submissions(id);
    const acc = subs.find((s) => s.kind === 'submit' && s.status === 'ACCEPTED' && s.mode === 'practice');
    setPrevSolution(acc ? (await api.submission(acc.id)).code : '// No accepted solution found.');
  };

  const rate = async (r: 'again' | 'hard' | 'good' | 'easy') => { const x = await api.rate(id, r); setReview(x); setRated(`${r} → next review ${x.dueDate} (in ${x.intervalDays} d)`); };

  // global shortcuts (outside the editor)
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void (e.shiftKey ? exec.current('submit') : exec.current('run')); }
      if ((e.ctrlKey || e.metaKey) && e.key === '`') { e.preventDefault(); setConsoleOpen((o) => { localStorage.setItem('av.console.open', o ? '0' : '1'); return !o; }); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void flush(); }
    };
    window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f);
  }, [flush]);

  const markers = useMemo(() => result?.diagnostics ?? [], [result]);

  if (error) return <div className="p-4 text-bad" role="alert">{error}</div>;
  if (!d) return <div className="p-4 text-muted">Loading…</div>;
  const p = d.problem;
  const hasTests = !!d.content;
  const solved = p.status.startsWith('solved');

  const header = (
    <div className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-1.5">
      <a href="#/problems" className="text-muted hover:text-fg" aria-label="Back to library">←</a>
      <strong className="truncate">{p.id}. {p.title}</strong>
      <span className={`diff-${p.difficulty}`}>{p.difficulty}</span>
      {p.solvedIn.map((l) => <span key={l} className="chip border-ok text-ok" title={`Accepted in ${LANGUAGE_LABEL[l]}`}>✓ {LANGUAGE_SHORT[l]}</span>)}
      {p.solvedIn.length > 0 && !p.solvedIn.includes('python') && language !== 'python' && hasTests && <button className="btn" onClick={() => void switchLanguage('python')} title="You have solved this in another language. Write the same solution in Python.">Try it in Python</button>}
      {mode === 'review' && <span className="chip border-accent text-accent">review mode · saved solution hidden</span>}
      <span className="flex-1" />
      <button className="btn" onClick={async () => { await api.bookmark(id, !p.bookmarked); setD({ ...d, problem: { ...p, bookmarked: !p.bookmarked } }); }} aria-pressed={p.bookmarked}>{p.bookmarked ? '★ Bookmarked' : '☆ Bookmark'}</button>
      {solved && (mode === 'practice' ? <button className="btn" onClick={() => go(problemLink(id, 'review'))} title="Solve again from scratch without seeing your saved solution">Practice again</button> : <button className="btn" onClick={() => go(problemLink(id))}>Exit review mode</button>)}
    </div>
  );

  const editorPane = (
    <div className="flex h-full flex-col bg-panel">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-2 py-1">
        <label className="flex items-center gap-1 text-muted">Language
          <select className="input" value={language} onChange={(e) => void switchLanguage(e.target.value as Language)} disabled={!hasTests}>
            {LANGUAGES.map((l) => <option key={l} value={l}>{LANGUAGE_LABEL[l]}</option>)}
          </select></label>
        <span className="text-[11px] text-muted" role="status">{save.state === 'saved' ? `Saved${save.at ? ' ' + new Date(save.at).toLocaleTimeString() : ''}` : save.state === 'dirty' ? 'Unsaved changes…' : 'Save failed — retrying on next edit'}</span>
        <span className="flex-1" />
        <label className="flex items-center gap-1 text-muted" title="Tick if you needed hints or help. Counts as 'solved with hints' on acceptance."><input type="checkbox" checked={usedHints} onChange={(e) => setUsedHints(e.target.checked)} />Used hints</label>
        <button className="btn" onClick={() => { setRightTab('mentor'); setMobileTab('results'); setMentorFocus((f) => ({ mode: 'hint', key: (f?.key ?? 0) + 1 })); }} title="Get help one level at a time from the local AI mentor (or the offline Coach if it is unavailable)">I’m stuck</button>
        <button className="btn" onClick={() => void execute('run')} disabled={!hasTests || !!running} title="Run all local tests (Ctrl+Enter)">▶ Run</button>
        <button className="btn btn-primary" onClick={() => void execute('submit')} disabled={!hasTests || !!running} title="Submit and record (Ctrl+Shift+Enter)">Submit</button>
      </div>
      <div className="min-h-[120px] flex-1">
        <CodeEditor modelKey={`p${id}-${mode}`} language={language} value={code} settings={settings} markers={markers} onChange={onChange} onRun={() => void exec.current('run')} onSubmit={() => void exec.current('submit')} onSave={() => void flush()} />
      </div>
      <ConsoleDock result={consoleCleared ? null : result} running={running} open={consoleOpen} onToggle={() => setConsoleOpen((o) => { localStorage.setItem('av.console.open', o ? '0' : '1'); return !o; })} onClear={() => setConsoleCleared(true)} />
      <div className="flex gap-3 border-t border-line px-2 py-0.5 text-[11px] text-muted">
        <span><span className="kbd">Ctrl+Enter</span> run</span><span><span className="kbd">Ctrl+Shift+Enter</span> submit</span><span><span className="kbd">Ctrl+S</span> save</span><span><span className="kbd">Ctrl+`</span> console</span>
      </div>
    </div>
  );

  const left = (
    <div className="flex h-full flex-col bg-panel">
      <div role="tablist" className="flex border-b border-line">
        <button role="tab" className="tab" aria-selected={leftTab === 'problem'} onClick={() => setLeftTab('problem')}>Problem</button>
        <button role="tab" className="tab" aria-selected={leftTab === 'coach'} onClick={() => setLeftTab('coach')}>Coach</button>
        <button role="tab" className="tab" aria-selected={leftTab === 'hints'} onClick={() => setLeftTab('hints')}>Hints{revealed ? ` (${revealed})` : ''}</button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {leftTab === 'problem' ? <DescriptionPanel d={d} onImportSaved={() => void api.problem(id).then(setD)} /> : leftTab === 'coach' ? <CoachPanel problemId={id} onAssisted={() => setUsedHints(true)} /> : <HintsPanel hints={d.content?.hints ?? []} revealed={revealed} onReveal={() => { setRevealed(revealed + 1); setUsedHints(true); }} />}
      </div>
    </div>
  );

  const right = (
    <div className="flex h-full flex-col bg-panel">
      <div role="tablist" className="flex border-b border-line">
        {(['results', 'visualize', 'tests', 'history', 'journal', 'notes', 'mentor'] as RightTab[]).map((t) => <button key={t} role="tab" className="tab capitalize" aria-selected={rightTab === t} onClick={() => setRightTab(t)}>{t}</button>)}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {rightTab === 'results' && (
          <>
            <ResultsPanel result={result} running={running} problem={p} kind={resultKind} testsAreLocal={d.content?.tests.length ?? 0} findings={findings} explainer={{ problemId: id, getWorkspace: () => latest.current }} />
            {mode === 'review' && result && resultKind === 'submit' && review && (
              <div className="space-y-2 border-t border-line p-3">
                <h3 className="font-semibold">Rate this review</h3>
                {result.status !== 'ACCEPTED' && <p className="text-muted">Not accepted yet — keep working, or rate &ldquo;Again&rdquo; to reset the schedule.</p>}
                <div className="flex gap-2">
                  {(['again', 'hard', 'good', 'easy'] as const).filter((r) => result.status === 'ACCEPTED' || r === 'again').map((r) => <button key={r} className="btn capitalize" onClick={() => void rate(r)} disabled={!!rated}>{r}</button>)}
                </div>
                {rated && <p className="text-ok" role="status">Recorded: {rated}</p>}
                {!prevSolution ? <button className="btn" onClick={() => void showPrevious()}>Show my earlier accepted solution</button> : <pre className="code max-h-72">{prevSolution}</pre>}
              </div>
            )}
            {result?.status === 'ACCEPTED' && resultKind === 'submit' && mode === 'practice' && (
              <div className="space-y-1 border-t border-line p-3"><p className="font-semibold text-ok">Solved. Now make it stick.</p><p className="text-muted">Explain in your own words why the algorithm works. It takes two minutes and is the best predictor that you will remember it.</p><button className="btn btn-primary" onClick={() => setRightTab('journal')}>Open the Journal</button></div>
            )}
            {review && mode === 'practice' && <p className="border-t border-line p-3 text-[11px] text-muted">Next review due {review.dueDate} (step {review.step + 1}).</p>}
          </>
        )}
        {rightTab === 'visualize' && (language === 'python' ? <p className="p-3 text-muted">Step-by-step visualization is available for TypeScript and JavaScript. Switch the language to trace this problem; the algorithm is the same.</p> : d.content ? <TracePanel problemId={id} code={code} tests={d.content.tests} request={traceReq} /> : <p className="p-3 text-muted">This problem has no local tests to trace.</p>)}
        {rightTab === 'tests' && <TestsPanel d={d} disabled={!!running || !hasTests} onRunOne={(i) => void execute('run', { indices: [i] })} onRunCustom={(input) => void execute('run', { custom: [{ input }] })} />}
        {rightTab === 'history' && <HistoryPanel items={history} onLoad={(sid) => void loadSubmission(sid)} reload={history.length} />}
        {rightTab === 'journal' && <JournalPanel problemId={id} refresh={journalKey} solved={solved} />}
        {rightTab === 'notes' && <NotesPanel problemId={id} notes={d.notes} />}
        {(rightTab === 'mentor' || mentorSeen) && (
          <div className={rightTab === 'mentor' ? 'h-full' : 'hidden'}>
            <MentorPanel key={id} scope="problem" problemId={id} getWorkspace={() => latest.current} focus={mentorFocus} onAssisted={() => setUsedHints(true)} onVisualizeTrace={(index) => { setTraceReq((r) => ({ index, key: (r?.key ?? 0) + 1 })); setRightTab('visualize'); }} />
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {header}
      <div className="min-h-0 flex-1">
        {narrow ? (
          <div className="flex h-full flex-col">
            <div role="tablist" className="flex border-b border-line bg-panel">
              {(['problem', 'code', 'results'] as const).map((t) => <button key={t} role="tab" className="tab capitalize" aria-selected={mobileTab === t} onClick={() => setMobileTab(t)}>{t}</button>)}
            </div>
            <div className="min-h-0 flex-1">{mobileTab === 'problem' ? left : mobileTab === 'code' ? editorPane : right}</div>
          </div>
        ) : (
          <Panels storageKey="av.panels.v1" defaults={[0.28, 0.44, 0.28]}>{[left, editorPane, right]}</Panels>
        )}
      </div>
      <span className="sr-only" data-loaded={loadedKey} />
      <span className="sr-only">{fmtDate(null)}</span>
    </div>
  );
}
