// Dynamic-programming exercises: small instances, tables with per-cell dependencies and formulas.
// `value` is the reference answer, computed by the code below and verified against brute force in tests.

export type DpValue = number; // Infinity is shown as ∞
export interface DpCell { r: number; c: number; value: DpValue; base: boolean; deps: [number, number][]; formula: string; /** recompute from the dependency values (used to verify the table) */ calc: (d: DpValue[]) => DpValue }
export interface DpProblem {
  id: string; title: string; statement: string; instance: string;
  rows: number; cols: number; rowLabels: string[]; colLabels: string[]; cells: DpCell[][]; answer: [number, number];
  identify: { state: string; transition: string; base: string; order: string; answer: string };
  /** one-line recurrence with blanks the learner completes: parts alternate text and blank indexes */
  recurrence: { parts: (string | { blank: number })[]; blanks: { options: string[]; correct: number }[] };
  /** distractors for the five identification questions */
  wrong: { state: string[]; transition: string[]; base: string[]; order: string[]; answer: string[] };
}
export const show = (v: DpValue): string => (v === Infinity ? '∞' : String(v));
const cell = (r: number, c: number, value: DpValue, base: boolean, deps: [number, number][], formula: string, calc: (d: DpValue[]) => DpValue): DpCell => ({ r, c, value, base, deps, formula, calc });

// ---- 1. climbing stairs ----
export function stairs(n = 7): DpProblem {
  const dp: number[] = [1, 1]; for (let i = 2; i <= n; i++) dp[i] = dp[i - 1]! + dp[i - 2]!;
  const row = dp.map((v, i) => i < 2 ? cell(0, i, v, true, [], 'base case', () => 1) : cell(0, i, v, false, [[0, i - 1], [0, i - 2]], `dp[${i - 1}] + dp[${i - 2}]`, (d) => d[0]! + d[1]!));
  return {
    id: 'stairs', title: 'Climbing stairs', statement: `You climb a staircase of ${n} steps, taking 1 or 2 steps at a time. In how many different orders of steps can you reach the top?`, instance: `n = ${n}`,
    rows: 1, cols: n + 1, rowLabels: ['ways'], colLabels: Array.from({ length: n + 1 }, (_, i) => String(i)), cells: [row], answer: [0, n],
    identify: { state: 'dp[i] = number of ways to reach step i', transition: 'dp[i] = dp[i−1] + dp[i−2]', base: 'dp[0] = 1 and dp[1] = 1', order: 'increasing i (each cell needs the two before it)', answer: `dp[${n}]` },
    recurrence: { parts: ['dp[i] = dp[i − ', { blank: 0 }, '] ', { blank: 1 }, ' dp[i − ', { blank: 2 }, ']'], blanks: [{ options: ['1', '2', '3'], correct: 0 }, { options: ['+', '×', 'max'], correct: 0 }, { options: ['1', '2', '3'], correct: 1 }] },
    wrong: { state: ['dp[i] = the largest step size used to reach i', 'dp[i] = number of steps taken in total'], transition: ['dp[i] = dp[i−1] × dp[i−2]', 'dp[i] = min(dp[i−1], dp[i−2]) + 1'], base: ['dp[0] = 0 and dp[1] = 0', 'dp[1] = 2'], order: ['decreasing i', 'any order works'], answer: ['dp[0]', `dp[${n - 1}]`] },
  };
}

// ---- 2. coin change (fewest coins) ----
export function coins(list = [1, 3, 4], amount = 9): DpProblem {
  const dp: number[] = [0]; for (let a = 1; a <= amount; a++) { dp[a] = Infinity; for (const c of list) if (a >= c && dp[a - c]! + 1 < dp[a]!) dp[a] = dp[a - c]! + 1; }
  const row = dp.map((v, a) => {
    if (a === 0) return cell(0, a, 0, true, [], 'base case', () => 0);
    const used = list.filter((c) => a >= c);
    return cell(0, a, v, false, used.map((c) => [0, a - c] as [number, number]), `min(${used.map((c) => `dp[${a - c}] + 1`).join(', ')})`, (d) => Math.min(...d.map((x) => x + 1)));
  });
  return {
    id: 'coins', title: 'Fewest coins', statement: `You have unlimited coins of values ${list.join(', ')}. What is the fewest coins that make exactly ${amount}? (∞ means impossible.) Note: taking the largest coin first is not always optimal.`, instance: `coins = [${list.join(', ')}], amount = ${amount}`,
    rows: 1, cols: amount + 1, rowLabels: ['fewest coins'], colLabels: Array.from({ length: amount + 1 }, (_, i) => String(i)), cells: [row], answer: [0, amount],
    identify: { state: 'dp[a] = fewest coins that make amount a', transition: 'dp[a] = 1 + min over coins c ≤ a of dp[a − c]', base: 'dp[0] = 0 (no coins make 0)', order: 'increasing amount (dp[a − c] is computed before dp[a])', answer: `dp[${amount}]` },
    recurrence: { parts: ['dp[a] = ', { blank: 0 }, ' over coins c of (dp[a − c] ', { blank: 1 }, ' 1)'], blanks: [{ options: ['min', 'max', 'sum'], correct: 0 }, { options: ['+', '−', '×'], correct: 0 }] },
    wrong: { state: ['dp[a] = the largest coin used for amount a', 'dp[a] = number of distinct ways to make a'], transition: ['dp[a] = dp[a − 1] + 1 only', 'dp[a] = max over coins of dp[a − c]'], base: ['dp[0] = 1', 'dp[0] = ∞'], order: ['decreasing amount', 'by coin value, largest first only'], answer: ['dp[0]', 'the largest value in the table'] },
  };
}

// ---- 3. longest common subsequence ----
export function lcs(a = 'ABCBD', b = 'BDCAB'): DpProblem {
  const m = a.length, n = b.length; const t = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) t[i]![j] = a[i - 1] === b[j - 1] ? t[i - 1]![j - 1]! + 1 : Math.max(t[i - 1]![j]!, t[i]![j - 1]!);
  const cells = t.map((row, i) => row.map((v, j) => {
    if (i === 0 || j === 0) return cell(i, j, 0, true, [], 'base case (an empty string)', () => 0);
    return a[i - 1] === b[j - 1]
      ? cell(i, j, v, false, [[i - 1, j - 1]], `letters match (${a[i - 1]}): dp[${i - 1}][${j - 1}] + 1`, (d) => d[0]! + 1)
      : cell(i, j, v, false, [[i - 1, j], [i, j - 1]], `letters differ (${a[i - 1]} vs ${b[j - 1]}): max(dp[${i - 1}][${j}], dp[${i}][${j - 1}])`, (d) => Math.max(d[0]!, d[1]!));
  }));
  return {
    id: 'lcs', title: 'Longest common subsequence', statement: `Find the length of the longest sequence of letters that appears, in order but not necessarily adjacent, in both "${a}" and "${b}".`, instance: `A = "${a}", B = "${b}"`,
    rows: m + 1, cols: n + 1, rowLabels: ['∅', ...a.split('')], colLabels: ['∅', ...b.split('')], cells, answer: [m, n],
    identify: { state: 'dp[i][j] = LCS length of the first i letters of A and the first j letters of B', transition: 'if A[i] = B[j]: dp[i−1][j−1] + 1, else max(dp[i−1][j], dp[i][j−1])', base: 'dp[0][j] = 0 and dp[i][0] = 0', order: 'row by row (each cell needs the cell above, to the left, or diagonal)', answer: `dp[${m}][${n}]` },
    recurrence: { parts: ['if A[i] = B[j]: dp[i][j] = dp[i − 1][j − 1] ', { blank: 0 }, ' 1, otherwise dp[i][j] = ', { blank: 1 }, '(dp[i − 1][j], dp[i][j − 1])'], blanks: [{ options: ['+', '−', '×'], correct: 0 }, { options: ['max', 'min', 'sum'], correct: 0 }] },
    wrong: { state: ['dp[i][j] = 1 if A[i] = B[j], else 0', 'dp[i][j] = number of common letters in A and B'], transition: ['dp[i][j] = dp[i−1][j] + dp[i][j−1]', 'dp[i][j] = min(dp[i−1][j], dp[i][j−1]) + 1'], base: ['dp[0][0] = 1', 'the first row is 1'], order: ['column order from the right', 'any order works'], answer: ['dp[0][0]', `dp[${m}][0]`] },
  };
}

// ---- 4. 0/1 knapsack ----
export function knapsack(w = [1, 3, 4, 5], v = [1, 4, 5, 7], cap = 7): DpProblem {
  const n = w.length; const t = Array.from({ length: n + 1 }, () => new Array<number>(cap + 1).fill(0));
  for (let i = 1; i <= n; i++) for (let c = 0; c <= cap; c++) t[i]![c] = Math.max(t[i - 1]![c]!, c >= w[i - 1]! ? t[i - 1]![c - w[i - 1]!]! + v[i - 1]! : -1);
  const cells = t.map((row, i) => row.map((val, c) => {
    if (i === 0) return cell(i, c, 0, true, [], 'base case (no items)', () => 0);
    const wi = w[i - 1]!, vi = v[i - 1]!;
    return c >= wi
      ? cell(i, c, val, false, [[i - 1, c], [i - 1, c - wi]], `max(skip: dp[${i - 1}][${c}], take: dp[${i - 1}][${c - wi}] + ${vi})`, (d) => Math.max(d[0]!, d[1]! + vi))
      : cell(i, c, val, false, [[i - 1, c]], `item ${i} (weight ${wi}) does not fit: dp[${i - 1}][${c}]`, (d) => d[0]!);
  }));
  return {
    id: 'knapsack', title: '0/1 knapsack', statement: `Items have weights [${w.join(', ')}] and values [${v.join(', ')}]. Each item can be taken at most once. What is the largest total value with total weight at most ${cap}?`, instance: `weights = [${w.join(', ')}], values = [${v.join(', ')}], capacity = ${cap}`,
    rows: n + 1, cols: cap + 1, rowLabels: ['no items', ...w.map((x, i) => `item ${i + 1} (w${x}, v${v[i]})`)], colLabels: Array.from({ length: cap + 1 }, (_, i) => String(i)), cells, answer: [n, cap],
    identify: { state: 'dp[i][c] = best value using only the first i items with capacity c', transition: 'dp[i][c] = max(dp[i−1][c], dp[i−1][c − w_i] + v_i) when item i fits, else dp[i−1][c]', base: 'dp[0][c] = 0 (no items, no value)', order: 'item by item (row i needs row i−1)', answer: `dp[${n}][${cap}]` },
    recurrence: { parts: ['dp[i][c] = ', { blank: 0 }, '(dp[i − 1][c], dp[i − ', { blank: 1 }, '][c − w] + v)'], blanks: [{ options: ['max', 'min', 'sum'], correct: 0 }, { options: ['1', '2', 'w'], correct: 0 }] },
    wrong: { state: ['dp[i][c] = weight used by the first i items', 'dp[i][c] = whether item i is taken'], transition: ['dp[i][c] = dp[i−1][c] + v_i always', 'dp[i][c] = max(dp[i][c−1], dp[i−1][c])'], base: ['dp[i][0] = 1', 'dp[0][c] = c'], order: ['capacity first, then items, in any order', 'rows from the last item upward'], answer: ['dp[0][0]', `dp[${n}][0]`] },
  };
}

// ---- 5. grid paths with an obstacle ----
export function gridPaths(rows = 4, cols = 5, blocked: [number, number] = [1, 2]): DpProblem {
  const t = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  const isB = (r: number, c: number) => r === blocked[0] && c === blocked[1];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) t[r]![c] = isB(r, c) ? 0 : r === 0 && c === 0 ? 1 : (r > 0 ? t[r - 1]![c]! : 0) + (c > 0 ? t[r]![c - 1]! : 0);
  const cells = t.map((row, r) => row.map((v, c) => {
    if (isB(r, c)) return cell(r, c, 0, true, [], 'blocked cell: 0 ways', () => 0);
    if (r === 0 && c === 0) return cell(r, c, 1, true, [], 'start: 1 way', () => 1);
    const deps: [number, number][] = []; if (r > 0) deps.push([r - 1, c]); if (c > 0) deps.push([r, c - 1]);
    return cell(r, c, v, false, deps, deps.map(([a, b]) => `dp[${a}][${b}]`).join(' + '), (d) => d.reduce((x, y) => x + y, 0));
  }));
  return {
    id: 'grid', title: 'Grid paths with an obstacle', statement: `A robot starts at the top-left of a ${rows}×${cols} grid and may move only right or down. The cell in row ${blocked[0]}, column ${blocked[1]} (counting from 0) is blocked. How many paths reach the bottom-right?`, instance: `${rows}×${cols} grid, blocked at (${blocked[0]}, ${blocked[1]})`,
    rows, cols, rowLabels: Array.from({ length: rows }, (_, i) => `row ${i}`), colLabels: Array.from({ length: cols }, (_, i) => `col ${i}`), cells, answer: [rows - 1, cols - 1],
    identify: { state: 'dp[r][c] = number of paths from the start to cell (r, c)', transition: 'dp[r][c] = dp[r−1][c] + dp[r][c−1] (0 if blocked)', base: 'dp[0][0] = 1; a blocked cell has 0', order: 'row by row, left to right', answer: `dp[${rows - 1}][${cols - 1}]` },
    recurrence: { parts: ['dp[r][c] = dp[', { blank: 0 }, '][c] + dp[r][', { blank: 1 }, ']'], blanks: [{ options: ['r − 1', 'r + 1', 'r'], correct: 0 }, { options: ['c − 1', 'c + 1', 'c'], correct: 0 }] },
    wrong: { state: ['dp[r][c] = the number of moves needed to reach (r, c)', 'dp[r][c] = whether (r, c) is blocked'], transition: ['dp[r][c] = dp[r−1][c] × dp[r][c−1]', 'dp[r][c] = max(dp[r−1][c], dp[r][c−1]) + 1'], base: ['dp[0][0] = 0', 'the whole first row is 0'], order: ['from the bottom-right to the top-left', 'any order works'], answer: ['dp[0][0]', `dp[0][${cols - 1}]`] },
  };
}

// ---- 6. edit distance ----
export function editDistance(a = 'SUN', b = 'SAT'): DpProblem {
  const m = a.length, n = b.length; const t = Array.from({ length: m + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) t[i]![j] = a[i - 1] === b[j - 1] ? t[i - 1]![j - 1]! : 1 + Math.min(t[i - 1]![j]!, t[i]![j - 1]!, t[i - 1]![j - 1]!);
  const cells = t.map((row, i) => row.map((v, j) => {
    if (i === 0 || j === 0) return cell(i, j, v, true, [], i === 0 ? `base: ${j} insertion(s)` : `base: ${i} deletion(s)`, () => v);
    return a[i - 1] === b[j - 1]
      ? cell(i, j, v, false, [[i - 1, j - 1]], `letters match (${a[i - 1]}): dp[${i - 1}][${j - 1}]`, (d) => d[0]!)
      : cell(i, j, v, false, [[i - 1, j], [i, j - 1], [i - 1, j - 1]], `1 + min(delete dp[${i - 1}][${j}], insert dp[${i}][${j - 1}], replace dp[${i - 1}][${j - 1}])`, (d) => 1 + Math.min(...d));
  }));
  return {
    id: 'edit', title: 'Edit distance', statement: `What is the fewest single-letter insertions, deletions and replacements that turn "${a}" into "${b}"?`, instance: `A = "${a}", B = "${b}"`,
    rows: m + 1, cols: n + 1, rowLabels: ['∅', ...a.split('')], colLabels: ['∅', ...b.split('')], cells, answer: [m, n],
    identify: { state: 'dp[i][j] = edits to turn the first i letters of A into the first j letters of B', transition: 'equal letters: dp[i−1][j−1]; otherwise 1 + min(dp[i−1][j], dp[i][j−1], dp[i−1][j−1])', base: 'dp[i][0] = i and dp[0][j] = j', order: 'row by row', answer: `dp[${m}][${n}]` },
    recurrence: { parts: ['if A[i] ≠ B[j]: dp[i][j] = 1 + ', { blank: 0 }, '(dp[i − 1][j], dp[i][j − 1], dp[i − 1][j − 1])'], blanks: [{ options: ['min', 'max', 'sum'], correct: 0 }] },
    wrong: { state: ['dp[i][j] = number of equal letters so far', 'dp[i][j] = 1 if the letters differ else 0'], transition: ['dp[i][j] = dp[i−1][j] + dp[i][j−1]', 'dp[i][j] = max(dp[i−1][j], dp[i][j−1])'], base: ['dp[i][0] = 0 and dp[0][j] = 0', 'dp[0][0] = 1'], order: ['column by column from the right', 'any order works'], answer: ['dp[0][0]', `dp[${m}][0]`] },
  };
}

export const DP_PROBLEMS: (() => DpProblem)[] = [stairs, coins, lcs, knapsack, gridPaths, editDistance].map((f) => () => f());
