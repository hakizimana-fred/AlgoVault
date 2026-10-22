export interface DiffLine { type: 'same' | 'add' | 'del'; text: string; /** 1-based line numbers in the old / new text */ a?: number; b?: number }

/** Line-based diff (longest common subsequence). Inputs are code files, so quadratic time is fine; very large inputs are rejected. */
export function diffLines(oldText: string, newText: string): DiffLine[] {
  const a = oldText.split('\n'), b = newText.split('\n');
  if (a.length * b.length > 4_000_000) throw new RangeError('Files too large to compare');
  const n = a.length, m = b.length;
  const t: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i]![j] = a[i] === b[j] ? t[i + 1]![j + 1]! + 1 : Math.max(t[i + 1]![j]!, t[i]![j + 1]!);
  const out: DiffLine[] = []; let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ type: 'same', text: a[i]!, a: i + 1, b: j + 1 }); i++; j++; }
    else if (t[i + 1]![j]! >= t[i]![j + 1]!) { out.push({ type: 'del', text: a[i]!, a: i + 1 }); i++; }
    else { out.push({ type: 'add', text: b[j]!, b: j + 1 }); j++; }
  }
  while (i < n) { out.push({ type: 'del', text: a[i]!, a: i + 1 }); i++; }
  while (j < m) { out.push({ type: 'add', text: b[j]!, b: j + 1 }); j++; }
  return out;
}

export function diffStats(d: DiffLine[]): { added: number; removed: number; unchanged: number } {
  return { added: d.filter((x) => x.type === 'add').length, removed: d.filter((x) => x.type === 'del').length, unchanged: d.filter((x) => x.type === 'same').length };
}

/** Collapses long unchanged stretches, keeping `context` lines around each change. */
export function collapse(d: DiffLine[], context = 2): (DiffLine | { type: 'skip'; count: number })[] {
  const keep = new Array(d.length).fill(false);
  d.forEach((x, i) => { if (x.type !== 'same') for (let k = Math.max(0, i - context); k <= Math.min(d.length - 1, i + context); k++) keep[k] = true; });
  const out: (DiffLine | { type: 'skip'; count: number })[] = []; let skipped = 0;
  d.forEach((x, i) => { if (keep[i] || !d.some((y) => y.type !== 'same')) { if (skipped) { out.push({ type: 'skip', count: skipped }); skipped = 0; } out.push(x); } else skipped++; });
  if (skipped) out.push({ type: 'skip', count: skipped });
  return out;
}
