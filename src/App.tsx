import { useEffect, useState } from 'react';
import { api, type Settings, type Status } from './lib/api.ts';
import { useRoute } from './lib/useRoute.ts';
import { Trials } from './pages/Trials.tsx';
import { Challenges } from './pages/Challenges.tsx';
import { KnowledgeBase } from './pages/KnowledgeBase.tsx';
import { RecursionLab } from './pages/RecursionLab.tsx';
import { Patterns } from './pages/Patterns.tsx';
import { Diagnostic } from './pages/Diagnostic.tsx';
import { Complexity } from './pages/Complexity.tsx';
import { DataStructures } from './pages/DataStructures.tsx';
import { Dashboard } from './pages/Dashboard.tsx';
import { Library } from './pages/Library.tsx';
import { Review } from './pages/Review.tsx';
import { Settings as SettingsPage } from './pages/Settings.tsx';
import { AiMentor } from './pages/AiMentor.tsx';
import { Workspace } from './pages/Workspace.tsx';

const NAV: [string, string][] = [['', 'Dashboard'], ['problems', 'Problems'], ['structures', 'Data Structures'], ['challenges', 'Challenges'], ['patterns', 'Pattern Trainer'], ['recursion', 'Recursion & DP'], ['complexity', 'Complexity Lab'], ['diagnostic', 'Diagnostic'], ['trials', 'Wizard Trials'], ['mentor', 'AI Mentor'], ['review', 'Review'], ['notes', 'Notes'], ['settings', 'Settings']];

export function App() {
  const route = useRoute();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [fatal, setFatal] = useState('');
  useEffect(() => {
    api.settings().then(setSettings).catch((e: Error) => setFatal(e.message));
    api.status().then(setStatus).catch(() => {});
  }, []);
  useEffect(() => { if (settings) document.documentElement.dataset.theme = settings.theme; }, [settings]);

  if (fatal) return <div className="p-6"><h1 className="text-base font-semibold text-bad">AlgoVault service unavailable</h1><p className="mt-2">{fatal}</p><p className="mt-2 text-muted">Start it with <span className="mono">pnpm start</span> (or <span className="mono">pnpm dev</span>) and reload.</p></div>;
  if (!settings) return <div className="p-6 text-muted">Starting…</div>;

  const section = route.path[0] ?? '';
  const id = Number(route.path[1]);
  let page: React.ReactNode;
  if (section === 'problem' && Number.isInteger(id)) page = <Workspace key={`${id}-${route.query.get('mode')}`} id={id} mode={route.query.get('mode') === 'review' ? 'review' : 'practice'} settings={settings} />;
  else if (section === 'problems') page = <Library />;
  else if (section === 'trials') page = <Trials settings={settings} />;
  else if (section === 'challenges') page = <Challenges settings={settings} />;
  else if (section === 'notes') page = <KnowledgeBase />;
  else if (section === 'recursion') page = <RecursionLab />;
  else if (section === 'patterns') page = <Patterns />;
  else if (section === 'diagnostic') page = <Diagnostic />;
  else if (section === 'structures') page = <DataStructures />;
  else if (section === 'complexity') page = <Complexity />;
  else if (section === 'review') page = <Review />;
  else if (section === 'mentor') page = <AiMentor sub={route.path[1] ?? ''} id={Number.isInteger(Number(route.path[2])) && route.path[2] ? Number(route.path[2]) : undefined} settings={settings} />;
  else if (section === 'settings') page = <SettingsPage settings={settings} onChange={setSettings} />;
  else page = <Dashboard />;
  const active = section === 'problem' ? 'problems' : section;

  return (
    <div className="flex h-full flex-col sm:flex-row">
      <nav aria-label="Main" className="flex shrink-0 items-center gap-1 border-b border-line bg-panel px-2 sm:w-40 sm:flex-col sm:items-stretch sm:border-b-0 sm:border-r sm:px-0 sm:py-2">
        <div className="px-3 py-1 font-semibold tracking-wide sm:pb-3">AlgoVault</div>
        {NAV.map(([href, label]) => (
          <a key={href} href={`#/${href}`} aria-current={active === href ? 'page' : undefined} className={`px-3 py-1 hover:bg-panel2 ${active === href ? 'bg-sel text-fg' : 'text-muted'}`}>{label}</a>
        ))}
        <div className="ml-auto px-3 text-[11px] text-muted sm:mt-auto sm:ml-0">
          <div title={status?.isolation}>{status ? (status.isolated ? '● sandbox: bubblewrap' : '▲ sandbox: degraded') : ''}</div>
          <div>{status ? 'offline-ready · local only' : ''}</div>
        </div>
      </nav>
      <main className="min-h-0 min-w-0 flex-1 overflow-auto" id="main">
        {status?.notice && <div role="alert" className="border-b border-warn bg-panel p-2 text-warn">{status.notice}</div>}
        {page}
      </main>
    </div>
  );
}
