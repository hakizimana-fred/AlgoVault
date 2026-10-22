import { useCallback, useEffect, useRef, useState } from 'react';
import { ASSIST_LEVELS } from '../../shared/coach.ts';
import { api, type CoachView } from '../lib/api.ts';

export function CoachPanel({ problemId, onAssisted }: { problemId: number; onAssisted: () => void }) {
  const [c, setC] = useState<CoachView | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string>('input');
  const timers = useRef<Record<string, number>>({});

  const load = useCallback(async (level?: number) => {
    try { setC(await api.coach(problemId, level)); } catch (e) { setError((e as Error).message); }
  }, [problemId]);
  useEffect(() => { setC(null); void load(); }, [load]);
  useEffect(() => () => { Object.values(timers.current).forEach((t) => window.clearTimeout(t)); }, []);

  if (error) return <p className="p-3 text-bad" role="alert">{error}</p>;
  if (!c) return <p className="p-3 text-muted">Loading…</p>;

  const raise = async () => {
    try { await api.coachLevel(problemId, c.maxLevel + 1); onAssisted(); await load(c.maxLevel + 1); } catch (e) { setError((e as Error).message); }
  };
  const onAnswer = (step: string, text: string) => {
    setC({ ...c, answers: { ...c.answers, [step]: text } });
    window.clearTimeout(timers.current[step]);
    timers.current[step] = window.setTimeout(() => void api.coachAnswer(problemId, step, text).catch(() => {}), 600);
  };
  const reveal = async (step: string) => {
    try { await api.coachAnswer(problemId, step, c.answers[step] ?? ''); const r = await api.coachReveal(problemId, step); setC((x) => (x ? { ...x, revealed: [...x.revealed, step], references: { ...x.references, [step]: r.reference } } : x)); } catch (e) { setError((e as Error).message); setTimeout(() => setError(''), 5000); }
  };

  return (
    <div className="space-y-2 p-3">
      <p className="text-muted">Work through these ten questions in your own words. Nothing is revealed unless you ask, one level at a time.</p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="chip" title={ASSIST_LEVELS[c.maxLevel]!.blurb}>Assistance: level {c.maxLevel} · {ASSIST_LEVELS[c.maxLevel]!.name}</span>
        {c.maxLevel < 3 && <button className="btn" onClick={() => void raise()} title={ASSIST_LEVELS[c.maxLevel + 1]!.blurb}>Need more help → level {c.maxLevel + 1} ({ASSIST_LEVELS[c.maxLevel + 1]!.name})</button>}
      </div>
      {c.maxLevel > 0 && <p className="text-[11px] text-warn">Using help is recorded: a later accepted solution counts as “solved with hints”.</p>}
      {!c.hasAuthoredGuide && <p className="text-[11px] text-muted">No problem-specific guide has been authored for this problem yet. Help below, if any, comes from general pattern guides and says so.</p>}

      {c.templates.length > 0 && (
        <details className="rounded border border-line p-2">
          <summary className="cursor-pointer font-semibold">Pattern guide{c.templates.length > 1 ? 's' : ''}: {c.templates.map((t) => t.name).join(', ')}</summary>
          {c.templates.map((t) => (
            <div key={t.id} className="mt-2 space-y-1">
              <div className="chip">general pattern guide — not specific to this problem</div>
              <h4 className="font-semibold">{t.name}</h4>
              <div className="text-[11px] uppercase tracking-wide text-muted">How to recognize it</div>
              <ul className="list-disc pl-5">{t.recognize.map((r) => <li key={r}>{r}</li>)}</ul>
              <p><span className="text-muted">Useful when: </span>{t.whenUseful}</p>
              {t.whyItWorks && <p><span className="text-muted">Why it works: </span>{t.whyItWorks}</p>}
              {t.pitfalls.length > 0 && <><div className="text-[11px] uppercase tracking-wide text-muted">Common pitfalls</div><ul className="list-disc pl-5">{t.pitfalls.map((r) => <li key={r}>{r}</li>)}</ul></>}
              {t.complexity && <p><span className="text-muted">Typical cost: </span>{t.complexity}</p>}
            </div>
          ))}
        </details>
      )}

      <ol className="space-y-1">
        {c.steps.map((s) => {
          const isOpen = open === s.id;
          const answered = (c.answers[s.id] ?? '').trim().length > 0;
          return (
            <li key={s.id} className="rounded border border-line">
              <button className="flex w-full items-center gap-2 px-2 py-1 text-left hover:bg-panel2" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? '' : s.id)}>
                <span className={answered ? 'text-ok' : 'text-muted'} aria-hidden>{answered ? '●' : '○'}</span>
                <span className="flex-1">{s.title}</span>
                {s.help.length > 0 && <span className="chip">{s.help.length} help</span>}
              </button>
              {isOpen && (
                <div className="space-y-1.5 border-t border-line p-2">
                  <p>{s.question}</p>
                  <textarea className="input h-20 w-full" aria-label={`Your answer: ${s.title}`} value={c.answers[s.id] ?? ''} onChange={(e) => onAnswer(s.id, e.target.value)} placeholder="Your own words…" />
                  {s.help.map((h, i) => (
                    <div key={i} className="rounded border border-line bg-bg p-2">
                      <div className="mb-0.5 flex gap-1.5 text-[11px] text-muted"><span className="chip">level {h.level}</span><span className="chip">{h.source === 'authored' ? 'authored for this problem' : `general: ${h.templateName}`}</span></div>
                      {h.text}
                    </div>
                  ))}
                  {c.maxLevel > 0 && s.help.length === 0 && <p className="text-[11px] text-muted">No authored help exists for this step at your level.</p>}
                  {s.hasReference && (c.references[s.id] ? (
                    <div className="rounded border border-accent bg-bg p-2"><div className="mb-0.5 text-[11px] text-accent">Reference answer (compare with yours)</div>{c.references[s.id]}</div>
                  ) : (
                    <button className="btn" onClick={() => void reveal(s.id)} disabled={(c.answers[s.id] ?? '').trim().length < 12} title="Write your own answer first">Compare with the reference answer</button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <p className="text-[11px] text-muted">A full worked solution is intentionally not provided; the guide helps you reach it yourself.</p>
    </div>
  );
}
