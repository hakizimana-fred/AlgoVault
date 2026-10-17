import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

/** Horizontal resizable panels. Widths are fractions that persist in localStorage. */
export function usePersistedSizes(key: string, defaults: number[]): [number[], (s: number[]) => void] {
  const [sizes, setSizes] = useState<number[]>(() => {
    try { const v = JSON.parse(localStorage.getItem(key) ?? 'null') as number[] | null; if (v && v.length === defaults.length && v.every((n) => n > 0.08)) return v; } catch { /* ignore */ }
    return defaults;
  });
  const set = useCallback((s: number[]) => { setSizes(s); try { localStorage.setItem(key, JSON.stringify(s)); } catch { /* ignore */ } }, [key]);
  return [sizes, set];
}

export function Panels({ storageKey, defaults, children }: { storageKey: string; defaults: number[]; children: ReactNode[] }) {
  const [sizes, setSizes] = usePersistedSizes(storageKey, defaults);
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef({ x: 0, a: 0, b: 0 });

  useEffect(() => {
    if (drag === null) return;
    const move = (e: PointerEvent) => {
      const w = box.current!.getBoundingClientRect().width;
      const d = (e.clientX - start.current.x) / w;
      const total = start.current.a + start.current.b;
      const a = Math.min(total - 0.1, Math.max(0.1, start.current.a + d));
      const next = [...sizes]; next[drag] = a; next[drag + 1] = total - a;
      setSizes(next);
    };
    const up = () => setDrag(null);
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [drag, sizes, setSizes]);

  const onKey = (i: number, e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const step = e.key === 'ArrowLeft' ? -0.02 : 0.02;
    const total = sizes[i]! + sizes[i + 1]!;
    const a = Math.min(total - 0.1, Math.max(0.1, sizes[i]! + step));
    const next = [...sizes]; next[i] = a; next[i + 1] = total - a; setSizes(next);
  };

  return (
    <div ref={box} className="flex h-full w-full min-h-0" style={drag !== null ? { userSelect: 'none', cursor: 'col-resize' } : undefined}>
      {children.map((c, i) => (
        <div key={i} className="contents">
          <div className="min-w-0 min-h-0 overflow-hidden" style={{ flex: `${sizes[i]} 1 0` }}>{c}</div>
          {i < children.length - 1 && (
            <div role="separator" aria-orientation="vertical" aria-label={`Resize panel ${i + 1}`} tabIndex={0} className={`splitter ${drag === i ? 'dragging' : ''}`}
              onPointerDown={(e) => { start.current = { x: e.clientX, a: sizes[i]!, b: sizes[i + 1]! }; setDrag(i); (e.target as HTMLElement).setPointerCapture?.(e.pointerId); }}
              onKeyDown={(e) => onKey(i, e)} onDoubleClick={() => setSizes(defaults)} />
          )}
        </div>
      ))}
    </div>
  );
}
