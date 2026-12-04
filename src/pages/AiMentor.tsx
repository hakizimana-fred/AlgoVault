import { useEffect, useRef, useState } from 'react';
import type { Conversation } from '../../shared/ai.ts';
import { ai } from '../features/ai-mentor/lib/ai-api.ts';
import { AiSettings } from '../features/ai-mentor/components/AiSettings.tsx';
import { ChallengeGenerator } from '../features/ai-mentor/components/ChallengeGenerator.tsx';
import { ChallengeSolver } from '../features/ai-mentor/components/ChallengeSolver.tsx';
import { MentorPanel } from '../features/ai-mentor/components/MentorPanel.tsx';
import { fmtDate, type Settings } from '../lib/api.ts';
import { go } from '../lib/useRoute.ts';

const TOPICS = ['Binary search', 'Two pointers', 'Sliding window', 'Hashing', 'Recursion', 'Backtracking', 'Dynamic programming', 'Graph algorithms', 'Trees', 'Heaps', 'Greedy algorithms', 'Complexity analysis', 'Advanced data structures'];
type Tab = 'learn' | 'complexity' | 'practice' | 'history' | 'settings';
const TABS: [Tab, string][] = [['learn', 'Concept teacher'], ['complexity', 'Complexity'], ['practice', 'Practice challenges'], ['history', 'History'], ['settings', 'Model settings']];

function History() {
  const [list, setList] = useState<Conversation[] | null>(null);
  const load = () => { void ai.conversations().then(setList); };
  useEffect(load, []);
  if (!list) return <p className="p-3 text-muted">Loading…</p>;
  return (
    <div className="space-y-2 p-3">
      <p className="text-muted">Mentor conversations are stored only on this computer.</p>
      {list.length === 0 ? <p>No conversations yet.</p> : <table className="dt"><thead><tr><th>Conversation</th><th>Where</th><th>Messages</th><th>Last used</th><th /></tr></thead><tbody>
        {list.map((c) => (
          <tr key={c.id}><td>{c.title}</td><td>{c.problemId ? <a className="text-accent" href={`#/problem/${c.problemId}`}>problem {c.problemId}</a> : `${c.scope}${c.topic ? ': ' + c.topic : ''}`}</td><td>{c.messageCount}</td><td>{fmtDate(c.updatedAt)}</td>
            <td className="space-x-1 whitespace-nowrap"><a className="btn !py-0" href={`/api/ai/conversations/${c.id}/export`} download>Export</a><a className="btn !py-0" href={`/api/ai/conversations/${c.id}/export?format=json`} download>JSON</a><button className="btn !py-0" onClick={async () => { if (window.confirm('Delete this conversation permanently?')) { await ai.remove(c.id); load(); } }}>Delete</button></td></tr>
        ))}</tbody></table>}
    </div>
  );
}

export function ComplexityMentor() {
  const [code, setCode] = useState('function solve(nums: number[]): number {\n  let best = 0;\n  for (let i = 0; i < nums.length; i++) {\n    for (let j = i; j < nums.length; j++) {\n      best = Math.max(best, nums[j] - nums[i]);\n    }\n  }\n  return best;\n}');
  const ref = useRef(code); ref.current = code;
  return (
    <div className="grid h-full min-h-0 gap-2 p-2 lg:grid-cols-2">
      <section className="flex min-h-0 flex-col gap-1 rounded border border-line bg-panel p-2"><label className="font-semibold" htmlFor="cx-code">Code to analyse</label><textarea id="cx-code" className="input mono min-h-[240px] flex-1" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} />
        <p className="text-[11px] text-muted">Measured growth for a function named <span className="mono">solve</span> is in the <a className="text-accent" href="#/complexity">Complexity Lab</a> (Experiments → “benchmark my own code”). Theory and measurement are different things; the lab shows both.</p></section>
      <section className="min-h-0 rounded border border-line bg-panel"><MentorPanel scope="complexity" topic="complexity-lab" defaultMode="complexity" modes={['complexity', 'ask']} getWorkspace={() => ({ code: ref.current, language: 'typescript' })} /></section>
    </div>
  );
}

export function AiMentor({ sub, id, settings }: { sub: string; id?: number; settings: Settings }) {
  const tab = (TABS.some(([t]) => t === sub) ? sub : 'learn') as Tab;
  const [topic, setTopic] = useState('Binary search');
  const nothing = useRef(() => ({ code: '', language: 'typescript' })).current;
  if (sub === 'challenge' && id !== undefined) return <ChallengeSolver id={id} settings={settings} />;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="border-b border-line bg-panel px-3 pt-2"><h1 className="text-base font-semibold">AI Mentor <span className="chip ml-1">local · offline-capable</span></h1>
        <div role="tablist" className="mt-1 flex flex-wrap">{TABS.map(([t, l]) => <button key={t} role="tab" className="tab" aria-selected={tab === t} onClick={() => go(`#/mentor/${t === 'learn' ? '' : t}`)}>{l}</button>)}</div></header>
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'learn' && (
          <div className="mx-auto grid h-full max-w-5xl min-h-0 gap-2 p-2 md:grid-cols-[200px_1fr]">
            <nav aria-label="Topics" className="space-y-0.5 overflow-auto"><p className="px-1 text-[11px] uppercase text-muted">Topic</p>{TOPICS.map((t) => <button key={t} className={`block w-full rounded px-2 py-1 text-left hover:bg-panel2 ${topic === t ? 'bg-sel' : ''}`} aria-current={topic === t} onClick={() => setTopic(t)}>{t}</button>)}
              <input className="input mt-1 w-full" placeholder="another topic…" aria-label="Custom topic" onKeyDown={(e) => { if (e.key === 'Enter' && e.currentTarget.value.trim()) { setTopic(e.currentTarget.value.trim().slice(0, 60)); e.currentTarget.value = ''; } }} /></nav>
            <section className="min-h-0 rounded border border-line bg-panel" aria-label={`Mentor: ${topic}`}><MentorPanel key={topic} scope="concept" topic={topic} defaultMode="concept" getWorkspace={nothing} modes={['concept', 'dp', 'visual', 'ask']} /></section>
          </div>
        )}
        {tab === 'complexity' && <ComplexityMentor />}
        {tab === 'practice' && <ChallengeGenerator />}
        {tab === 'history' && <History />}
        {tab === 'settings' && <AiSettings />}
      </div>
    </div>
  );
}
