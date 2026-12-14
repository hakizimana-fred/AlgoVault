import { useEffect, useRef, useState } from 'react';
import { api, fmtDate, type Settings as S, type Status } from '../lib/api.ts';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="rounded border border-line bg-panel p-3"><h2 className="mb-2 font-semibold">{title}</h2><div className="space-y-2">{children}</div></section>;
}
function Row({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return <label className="grid grid-cols-[200px_1fr] items-center gap-2"><span>{label}{hint && <span className="block text-[11px] text-muted">{hint}</span>}</span><span className="flex items-center gap-2">{children}</span></label>;
}

export function Settings({ settings, onChange }: { settings: S; onChange: (s: S) => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [backups, setBackups] = useState<{ name: string; bytes: number; mtime: string }[]>([]);
  const [msg, setMsg] = useState('');
  const [intervals, setIntervals] = useState(settings.reviewIntervals);
  const file = useRef<HTMLInputElement>(null);
  const refresh = () => { void api.status().then(setStatus); void api.backups().then(setBackups); };
  useEffect(refresh, []);
  const patch = async (p: Partial<S>) => { try { onChange(await api.saveSettings(p)); setMsg(''); } catch (e) { setMsg((e as Error).message); } };
  const num = (v: string, d: number) => (Number.isFinite(Number(v)) && v !== '' ? Number(v) : d);

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <h1 className="text-base font-semibold">Settings</h1>
      {msg && <p className="text-bad" role="alert">{msg}</p>}
      <Section title="Appearance and editor">
        <Row label="Theme"><select className="input" value={settings.theme} onChange={(e) => void patch({ theme: e.target.value as S['theme'] })}><option value="dark">Dark</option><option value="light">Light</option></select></Row>
        <Row label="Font size"><input className="input w-20" type="number" min={10} max={28} value={settings.fontSize} onChange={(e) => void patch({ fontSize: num(e.target.value, 14) })} /></Row>
        <Row label="Tab size"><input className="input w-20" type="number" min={1} max={8} value={settings.tabSize} onChange={(e) => void patch({ tabSize: num(e.target.value, 2) })} /></Row>
        <Row label="Word wrap"><input type="checkbox" checked={settings.wordWrap} onChange={(e) => void patch({ wordWrap: e.target.checked })} /></Row>
        <Row label="Minimap"><input type="checkbox" checked={settings.minimap} onChange={(e) => void patch({ minimap: e.target.checked })} /></Row>
        <Row label="Vim keybindings" hint="Modal editing in the code editor. Typing jk in insert mode returns to normal mode."><input type="checkbox" checked={settings.vimMode} onChange={(e) => void patch({ vimMode: e.target.checked })} /></Row>
        <Row label="Default language"><select className="input" value={settings.defaultLanguage} onChange={(e) => void patch({ defaultLanguage: e.target.value as S['defaultLanguage'] })}><option value="typescript">TypeScript</option><option value="javascript">JavaScript</option><option value="python">Python</option></select></Row>
        <Row label="Type-check TypeScript" hint="Type errors are shown but do not block running."><input type="checkbox" checked={settings.typeCheck} onChange={(e) => void patch({ typeCheck: e.target.checked })} /></Row>
      </Section>
      <Section title="Execution limits">
        <Row label="Per-test time limit (ms)"><input className="input w-24" type="number" value={settings.limits.perTestMs} onChange={(e) => void patch({ limits: { ...settings.limits, perTestMs: num(e.target.value, 2000) } })} /></Row>
        <Row label="Total time limit (ms)"><input className="input w-24" type="number" value={settings.limits.totalMs} onChange={(e) => void patch({ limits: { ...settings.limits, totalMs: num(e.target.value, 15000) } })} /></Row>
        <Row label="Memory limit (MB)" hint="V8 heap limit of the sandboxed process"><input className="input w-24" type="number" value={settings.limits.memoryMb} onChange={(e) => void patch({ limits: { ...settings.limits, memoryMb: num(e.target.value, 256) } })} /></Row>
        <Row label="Output limit (KB per test)"><input className="input w-24" type="number" value={settings.limits.outputKb} onChange={(e) => void patch({ limits: { ...settings.limits, outputKb: num(e.target.value, 64) } })} /></Row>
        <p className="text-[11px] text-muted">Code isolation: {status?.isolation ?? '…'}</p>
        {status && !status.isolated && <p className="text-warn" role="alert">Degraded isolation: install bubblewrap (sudo apt install bubblewrap) to block network and filesystem access.</p>}
      </Section>
      <Section title="Local AI Mentor">
        <p className="text-muted">The mentor runs on a model on this computer (Ollama). Choose a model, download one, and set Strict Learning Mode on the <a className="text-accent" href="#/mentor/settings">AI settings page</a>. {settings.ai.enabled ? (settings.ai.model ? `Selected model: ${settings.ai.model}.` : 'No model selected yet.') : 'The mentor is switched off.'}</p>
      </Section>
      <Section title="Review scheduler">
        <Row label="Intervals (days)" hint="Comma separated. Later steps grow by the ease factor."><input className="input w-40" value={intervals} onChange={(e) => setIntervals(e.target.value)} onBlur={() => void patch({ reviewIntervals: intervals })} /></Row>
        <p className="text-[11px] text-muted">Applies to reviews scheduled from now on; existing schedule items keep their current due date.</p>
      </Section>
      <Section title="Backups">
        <Row label="Automatic backup every (hours)"><input className="input w-24" type="number" value={settings.backupIntervalHours} onChange={(e) => void patch({ backupIntervalHours: num(e.target.value, 24) })} /></Row>
        <Row label="Keep latest backups"><input className="input w-24" type="number" value={settings.backupKeep} onChange={(e) => void patch({ backupKeep: num(e.target.value, 14) })} /></Row>
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={async () => { const r = await api.createBackup(); setMsg(`Backup created: ${r.path}`); refresh(); }}>Back up now</button>
          <a className="btn" href="/api/export" download>Export all data (JSON)</a>
          <a className="btn" href="/api/export/solutions" download>Export solutions (Markdown)</a>
          <button className="btn" onClick={() => file.current?.click()}>Restore from export…</button>
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
            if (!window.confirm('Restoring REPLACES all progress, notes, drafts and settings with the contents of this file. A safety backup of the current data is created first. Continue?')) return;
            try { const data = JSON.parse(await f.text()); const r = await api.restore(data); setMsg(`Restored ${r.rows} records. Safety backup: ${r.safetyBackup}. Reloading…`); window.setTimeout(() => window.location.reload(), 1200); }
            catch (err) { setMsg(`Restore failed: ${(err as Error).message}`); }
          }} />
        </div>
        <p className="text-[11px] text-muted">Data folder: <span className="mono">{status?.dataDir}</span><br />Backups folder: <span className="mono">{status?.backupDir}</span></p>
        {backups.length > 0 && <table className="dt"><thead><tr><th>Backup</th><th>Created</th><th className="text-right">Size</th></tr></thead><tbody>
          {backups.slice(0, 8).map((b) => <tr key={b.name}><td className="mono">{b.name}</td><td>{fmtDate(b.mtime)}</td><td className="mono text-right">{(b.bytes / 1024).toFixed(0)} KB</td></tr>)}</tbody></table>}
      </Section>
    </div>
  );
}
