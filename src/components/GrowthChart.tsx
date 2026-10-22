import { useMemo, useState } from 'react';
import type { BenchSeries } from '../../shared/complexity.ts';

const COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)'];
const DASH = ['', '6 3', '2 3', '10 3 2 3']; // secondary encoding: not colour alone
const W = 560, H = 280, M = { l: 52, r: 96, t: 10, b: 34 };

function Marker({ i, x, y, c }: { i: number; x: number; y: number; c: string }) {
  const r = 4;
  if (i % 4 === 0) return <circle cx={x} cy={y} r={r} fill={c} stroke="var(--panel)" strokeWidth={2} />;
  if (i % 4 === 1) return <rect x={x - r} y={y - r} width={2 * r} height={2 * r} fill={c} stroke="var(--panel)" strokeWidth={2} />;
  if (i % 4 === 2) return <polygon points={`${x},${y - r - 1} ${x + r + 1},${y + r} ${x - r - 1},${y + r}`} fill={c} stroke="var(--panel)" strokeWidth={2} />;
  return <polygon points={`${x},${y - r - 1} ${x + r + 1},${y} ${x},${y + r + 1} ${x - r - 1},${y}`} fill={c} stroke="var(--panel)" strokeWidth={2} />;
}

const fmt = (ms: number) => (ms < 1 ? ms.toFixed(2) : ms < 100 ? ms.toFixed(1) : String(Math.round(ms)));

export function GrowthChart({ series, unit }: { series: BenchSeries[]; unit: string }) {
  const [log, setLog] = useState(true);
  const [table, setTable] = useState(false);
  const [hover, setHover] = useState<{ s: number; p: number } | null>(null);
  const geo = useMemo(() => {
    const pts = series.flatMap((s) => s.points.filter((p) => p.ms !== null).map((p) => ({ n: p.n, ms: p.ms! })));
    if (!pts.length) return null;
    const ns = pts.map((p) => p.n), ms = pts.map((p) => Math.max(p.ms, 0.01));
    const x0 = Math.min(...ns), x1 = Math.max(...ns);
    const y1 = Math.max(...ms), y0 = log ? Math.min(...ms) : 0;
    const X = (n: number) => M.l + ((Math.log(n) - Math.log(x0)) / (Math.log(x1) - Math.log(x0) || 1)) * (W - M.l - M.r);
    const Y = (v: number) => { v = Math.max(v, 0.01); return log ? H - M.b - ((Math.log(v) - Math.log(y0 * 0.8)) / (Math.log(y1 * 1.15) - Math.log(y0 * 0.8) || 1)) * (H - M.b - M.t) : H - M.b - (v / (y1 * 1.08)) * (H - M.b - M.t); };
    const yTicks = log ? [0.01, 0.1, 1, 10, 100, 1000, 10000].filter((t) => t >= y0 * 0.8 && t <= y1 * 1.15) : [0, 0.25, 0.5, 0.75, 1].map((f) => f * y1 * 1.08);
    return { X, Y, xTicks: [...new Set(series.flatMap((s) => s.points.map((p) => p.n)))], yTicks };
  }, [series, log]);

  if (!geo) return <p className="text-warn">No measurable points (everything timed out or failed).</p>;
  const { X, Y, xTicks, yTicks } = geo;
  const tip = hover ? series[hover.s]!.points[hover.p]! : null;

  return (
    <figure className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <ul className="flex flex-wrap gap-3" aria-label="Legend">
          {series.map((s, i) => <li key={s.id} className="flex items-center gap-1.5"><svg width="26" height="10" aria-hidden><line x1="0" y1="5" x2="26" y2="5" stroke={COLORS[i % 4]} strokeWidth="2" strokeDasharray={DASH[i % 4]} /><Marker i={i} x={13} y={5} c={COLORS[i % 4]!} /></svg><span>{s.name}</span></li>)}
        </ul>
        <span className="flex-1" />
        <button className="btn" onClick={() => setLog(!log)} aria-pressed={log} title="On a log-log chart, a power law n^k is a straight line with slope k">{log ? 'Log–log axes' : 'Linear y-axis'}</button>
        <button className="btn" onClick={() => setTable(!table)} aria-pressed={table}>{table ? 'Show chart' : 'Show table'}</button>
      </div>
      {table ? (
        <table className="mono w-full border-collapse text-[12px]">
          <thead><tr><th className="border border-line px-2 text-left">n</th>{series.map((s) => <th key={s.id} className="border border-line px-2 text-right font-normal">{s.name} (ms)</th>)}</tr></thead>
          <tbody>{xTicks.map((n) => <tr key={n}><td className="border border-line px-2">{n}</td>{series.map((s) => { const p = s.points.find((q) => q.n === n); return <td key={s.id} className="border border-line px-2 text-right">{p?.ms != null ? fmt(p.ms) : p?.status === 'timeout' ? 'timed out' : p?.status === 'error' ? 'error' : '—'}</td>; })}</tr>)}</tbody>
        </table>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[640px]" role="img" aria-label={`Measured running time against ${unit}`}>
          {yTicks.map((t) => <g key={t}><line x1={M.l} x2={W - M.r} y1={Y(t)} y2={Y(t)} stroke="var(--line)" strokeWidth="1" /><text x={M.l - 6} y={Y(t) + 4} textAnchor="end" fontSize="10" fill="var(--muted)">{fmt(t)}</text></g>)}
          {xTicks.map((n) => <text key={n} x={X(n)} y={H - M.b + 14} textAnchor="middle" fontSize="10" fill="var(--muted)">{n}</text>)}
          <text x={(M.l + W - M.r) / 2} y={H - 4} textAnchor="middle" fontSize="10" fill="var(--muted)">{unit}{log ? ' (log scale)' : ''}</text>
          <text x={12} y={(H - M.b) / 2} fontSize="10" fill="var(--muted)" transform={`rotate(-90 12 ${(H - M.b) / 2})`} textAnchor="middle">time, ms{log ? ' (log scale)' : ''}</text>
          {series.map((s, i) => {
            const ok = s.points.filter((p) => p.ms !== null);
            const last = ok[ok.length - 1];
            return (
              <g key={s.id}>
                <polyline fill="none" stroke={COLORS[i % 4]} strokeWidth="2" strokeDasharray={DASH[i % 4]} strokeLinejoin="round" points={ok.map((p) => `${X(p.n)},${Y(p.ms!)}`).join(' ')} />
                {ok.map((p) => { const pi = s.points.indexOf(p); return <g key={p.n} onMouseEnter={() => setHover({ s: i, p: pi })} onMouseLeave={() => setHover(null)}><circle cx={X(p.n)} cy={Y(p.ms!)} r={11} fill="transparent" /><Marker i={i} x={X(p.n)} y={Y(p.ms!)} c={COLORS[i % 4]!} /></g>; })}
                {last && <text x={X(last.n) + 8} y={Y(last.ms!) + 4} fontSize="11" fill="var(--fg)">{s.name.length > 16 ? s.name.slice(0, 15) + '…' : s.name}</text>}
              </g>
            );
          })}
          {hover && tip && tip.ms !== null && <g pointerEvents="none"><rect x={Math.min(X(tip.n) + 8, W - 150)} y={Math.max(Y(tip.ms) - 36, 2)} width="140" height="30" rx="3" fill="var(--panel2)" stroke="var(--line)" /><text x={Math.min(X(tip.n) + 14, W - 144)} y={Math.max(Y(tip.ms) - 22, 16)} fontSize="10" fill="var(--fg)">{series[hover.s]!.name.slice(0, 22)}</text><text x={Math.min(X(tip.n) + 14, W - 144)} y={Math.max(Y(tip.ms) - 10, 28)} fontSize="10" fill="var(--muted)">n = {tip.n} · {fmt(tip.ms)} ms</text></g>}
        </svg>
      )}
    </figure>
  );
}
