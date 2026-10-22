export interface ExperimentMeta {
  id: string; title: string; blurb: string; sizes: number[]; signature: string; unit: string;
  impls: { id: string; name: string; time: string; space: string }[];
}
export interface BenchPoint { n: number; ms: number | null; medianMs: number | null; status: 'ok' | 'timeout' | 'error'; error?: string }
export interface BenchSeries { id: string; name: string; claimedTime: string; claimedSpace: string; points: BenchPoint[] }

/** What the learner can predict about how the running time reacts when the input size is doubled. */
export const PREDICTIONS = [
  { id: 'flat', label: 'about the same', test: (r: number) => r < 1.35 },
  { id: 'double', label: 'about 2× (linear-ish)', test: (r: number) => r >= 1.35 && r < 2.8 },
  { id: 'quad', label: 'about 4× (quadratic-ish)', test: (r: number) => r >= 2.8 && r < 6 },
  { id: 'steep', label: 'more than 6× (cubic, exponential…)', test: (r: number) => r >= 6 },
] as const;
export type PredictionId = (typeof PREDICTIONS)[number]['id'];

/**
 * Empirical growth of a measured series: least-squares slope of log(time) against log(n) over the LARGEST sizes
 * (the smallest ones are dominated by fixed overhead and JIT warm-up and would flatten the slope), and the time ratio
 * when n doubles. Returns null when fewer than 3 usable points exist or times are below clock noise.
 * This describes the measurements; it does not identify a complexity class.
 */
export function growthOf(points: BenchPoint[], minMs = 0.05): { exponent: number; doublingRatio: number; usable: number } | null {
  const usable = points.filter((p) => p.ms !== null && p.ms >= minMs);
  if (usable.length < 3) return null;
  const pts = usable.slice(-4);
  const xs = pts.map((p) => Math.log(p.n)), ys = pts.map((p) => Math.log(p.ms!));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0, den = 0;
  for (let i = 0; i < xs.length; i++) { num += (xs[i]! - mx) * (ys[i]! - my); den += (xs[i]! - mx) ** 2; }
  if (den === 0) return null;
  const exponent = num / den;
  // doubling ratio from the largest measurable step, expressed per factor-of-two of n
  const a = pts[pts.length - 2]!, b = pts[pts.length - 1]!;
  const doublingRatio = Math.pow(b.ms! / a.ms!, Math.log(2) / Math.log(b.n / a.n));
  return { exponent, doublingRatio, usable: usable.length };
}

export function predictionFor(ratio: number): PredictionId { return PREDICTIONS.find((p) => p.test(ratio))!.id; }

export const CLASSES = [
  { name: 'O(1)', title: 'Constant', example: 'array[i], map lookup, push to the end', n1000: '1', note: 'Does not grow with the input.' },
  { name: 'O(log n)', title: 'Logarithmic', example: 'binary search, descending a balanced tree', n1000: '≈ 10', note: 'Doubling n adds one step.' },
  { name: 'O(n)', title: 'Linear', example: 'one pass over an array', n1000: '1,000', note: 'Doubling n doubles the work.' },
  { name: 'O(n log n)', title: 'Linearithmic', example: 'merge sort, heap sort, sort-then-scan', n1000: '≈ 10,000', note: 'Slightly worse than doubling.' },
  { name: 'O(n²)', title: 'Quadratic', example: 'all pairs, nested loops, bubble sort', n1000: '1,000,000', note: 'Doubling n quadruples the work.' },
  { name: 'O(2ⁿ)', title: 'Exponential', example: 'all subsets, naive recursive Fibonacci', n1000: 'astronomically large', note: 'Adding one item doubles the work.' },
  { name: 'O(n!)', title: 'Factorial', example: 'all permutations, brute-force travelling salesman', n1000: 'astronomically large', note: 'n = 10 is already 3.6 million.' },
] as const;

export const CHOICES = CLASSES.map((c) => c.name);

export interface ExerciseView { id: string; kind: 'time' | 'space' | 'amortized' | 'worst-case'; question: string; code: string; choices: string[] }

/**
 * Normalises a learner's complexity statement ("O(n log n)", "n*log(n)", "O(n²)", "O(n + q)") to a canonical key so it
 * can be compared with the expected answer: "n", "nlogn", "n^2", "logn", "1", "n+q", "2^n".
 */
export function normalizeBigO(raw: string): string {
  let s = raw.toLowerCase().trim();
  const m = /o\s*\(([^]*)\)/.exec(s); if (m) s = m[1]!;
  s = s.replace(/²/g, '^2').replace(/³/g, '^3').replace(/ⁿ/g, 'n').replace(/[·×*⋅]/g, '').replace(/\s+/g, '');
  s = s.replace(/log(?:2|₂)?\(?([a-z])\)?/g, 'log$1').replace(/lg\(?([a-z])\)?/g, 'log$1').replace(/\^\{?(\d)\}?/g, '^$1');
  if (/^([a-z])\1$/.test(s)) s = `${s[0]}^2`; // "nn" (n·n)
  else if (/^[a-z]\d$/.test(s)) s = `${s[0]}^${s[1]}`; // "n2"
  return s;
}

export type ComplexityVerdict = 'optimal' | 'valid-alternative' | 'mismatch' | 'missing';
export function judgeComplexity(claim: string, optimal: string[], alsoValid: string[] = []): ComplexityVerdict {
  if (!claim.trim()) return 'missing';
  const k = normalizeBigO(claim);
  if (optimal.map(normalizeBigO).includes(k)) return 'optimal';
  if (alsoValid.map(normalizeBigO).includes(k)) return 'valid-alternative';
  return 'mismatch';
}
