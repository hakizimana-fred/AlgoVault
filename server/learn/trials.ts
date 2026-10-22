import type { DatabaseSync } from 'node:sqlite';
import { CHOICES, judgeComplexity, type ComplexityVerdict } from '../../shared/complexity.ts';
import { assessIdeas, type Assessment, type Idea } from '../../shared/explain.ts';
import { detectPatterns } from '../../shared/patterns.ts';
import type { Finding, Language, RunResult } from '../../shared/types.ts';
import { HttpError } from '../core/progress.ts';
import { buildSuite, clampParams, runChallenge, statementOf, templateById, type ChallengeParams, type Template } from './challenges.ts';
import { diagnose } from './detective.ts';

/**
 * Wizard Trials: an unfamiliar problem with no topic, no hints and no Coach. The learner must understand it, read the
 * constraints, plan, implement, state complexity, justify, and then solve a related variation. Feedback is reported
 * per dimension; there is deliberately NO overall score.
 */

export const STAGES = ['understand', 'constraints', 'approach', 'implement', 'complexity', 'justify', 'variation'] as const;
export type Stage = (typeof STAGES)[number] | 'done' | 'abandoned';

interface Complexity { optimal: string[]; also: string[] }
interface TrialDef {
  id: string; title: string;
  main: { template: string; params: Partial<ChallengeParams> };
  variation: { template: string; params: Partial<ChallengeParams>; twist: string };
  /** accepted technique names for the planning step */
  techniques: string[];
  /** the slowest class that still fits the limits for the largest input, and why */
  feasible: { maxClass: string; why: string };
  time: Complexity; space: Complexity;
  ideas: Idea[];
  approach: string;
}

export const TRIALS: TrialDef[] = [
  { id: 'pairs', title: 'Pair with a target sum → counting pairs', main: { template: 'find-pair', params: { size: 200, range: 1_000_000, stressSize: 100_000 } }, variation: { template: 'count-pairs', params: { size: 200, range: 50, stressSize: 100_000 }, twist: 'Instead of finding one pair, count every pair. Duplicates now matter.' },
    techniques: ['hashing', 'two-pointers'], feasible: { maxClass: 'O(n log n)', why: 'With 100,000 numbers, checking every pair is about 5·10⁹ operations: far too slow for a 2-second limit. O(n log n) (sort) or O(n) (hash map) is fine.' },
    time: { optimal: ['n'], also: ['nlogn'] }, space: { optimal: ['n'], also: ['1'] },
    ideas: [{ id: 'partner', label: 'The partner of each value is target − value', any: ['complement', 'target -', 'target minus', 'target −', 'partner', 'difference', 'other number', 'need'], required: true, review: 'For one number, which single value would complete the sum?' }, { id: 'lookup', label: 'A fast lookup (hash map/set) or sorting + two pointers replaces the inner search', any: ['map', 'hash', 'dictionary', 'set', 'lookup', 'look up', 'sort', 'two pointer'], required: true, review: 'Which data structure answers “have I seen this value?” in constant time?' }, { id: 'tradeoff', label: 'The memory/time trade-off', any: ['memory', 'space', 'extra', 'trade', 'instead of', 'faster', 'o(n)', 'quadratic'], review: 'What do you spend to remove the inner loop?' }],
    approach: 'Remember the values already seen in a hash map; for each number look up target − number. One pass, O(n) time, O(n) space. For counting, store how many times each value was seen and add that count.' },
  { id: 'boundaries', title: 'First position not smaller → counting in sorted data', main: { template: 'lower-bound', params: { size: 200, range: 1_000_000, distribution: 'duplicates', stressSize: 300_000 } }, variation: { template: 'count-occurrences', params: { size: 200, range: 100, stressSize: 300_000 }, twist: 'Now count how many times the target appears, still in logarithmic time.' },
    techniques: ['binary-search'], feasible: { maxClass: 'O(n)', why: 'A single query over 300,000 numbers can even be answered by a scan within the limit, but the statement asks for O(log n), and many repeated queries would not tolerate a scan.' },
    time: { optimal: ['logn'], also: ['n'] }, space: { optimal: ['1'], also: [] },
    ideas: [{ id: 'sorted', label: 'It relies on the data being sorted', any: ['sorted', 'order', 'non-decreasing', 'ascending'], required: true, review: 'What property of the input lets one comparison discard many elements?' }, { id: 'halve', label: 'Each comparison halves the remaining range', any: ['half', 'halve', 'middle', 'mid', 'discard', 'divide'], required: true, review: 'How many elements remain after each step?' }, { id: 'bounds', label: 'How the boundaries are kept consistent (invariant, mid + 1)', any: ['invariant', 'lo', 'hi', 'low', 'high', 'boundary', 'mid + 1', 'mid+1', 'range', 'left', 'right'], review: 'State what is guaranteed about the answer’s position inside [lo, hi].' }],
    approach: 'Binary search on the sorted array for the first index whose value is ≥ target (lo = mid + 1 when the middle is too small, otherwise hi = mid). Counting uses two such searches: first position of target + 1 minus first position of target.' },
  { id: 'ways', title: 'Counting step sequences → arbitrary step sets', main: { template: 'count-ways', params: { size: 20, stressSize: 35 } }, variation: { template: 'count-ways-set', params: { size: 20, stressSize: 25 }, twist: 'The allowed step sizes are now given as a list instead of being fixed.' },
    techniques: ['dynamic-programming'], feasible: { maxClass: 'O(n²)', why: 'n is only 35, but trying every sequence grows exponentially (about 10¹⁶ sequences). Any polynomial method is fast enough; the exponential one is not.' },
    time: { optimal: ['n'], also: ['n^2', 'nk', 'n*k', 'n·k'] }, space: { optimal: ['n'], also: ['1'] },
    ideas: [{ id: 'recurrence', label: 'The count for n is the sum of the counts for n − 1, n − 2, n − 3', any: ['sum of', 'previous three', 'n-1', 'n - 1', 'n−1', 'last step', 'recurrence', 'previous'], required: true, review: 'Think about the last step taken: what are the possibilities?' }, { id: 'base', label: 'The base case (one way to make 0)', any: ['base', 'dp[0]', 'zero', '0 stairs', 'n = 0', 'n=0', 'first'], required: true, review: 'How many ways are there to climb 0 stairs, and why does the recurrence need it?' }, { id: 'reuse', label: 'Results are stored so each subproblem is solved once', any: ['store', 'memo', 'table', 'cache', 'reuse', 'overlap', 'once', 'repeat'], review: 'Why is plain recursion exponential here?' }],
    approach: 'Dynamic programming: ways[i] = ways[i − 1] + ways[i − 2] + ways[i − 3] with ways[0] = 1, filled from small to large. For a general step set, sum ways[i − s] over every allowed step s.' },
  { id: 'stretches', title: 'Best sum of a stretch → best product', main: { template: 'max-subarray', params: { size: 200, range: 1000, stressSize: 100_000 } }, variation: { template: 'max-product', params: { size: 25 }, twist: 'Now maximise the product instead of the sum. Negative numbers behave differently.' },
    techniques: ['dynamic-programming', 'greedy'], feasible: { maxClass: 'O(n log n)', why: 'With 100,000 numbers, checking every stretch (O(n²), 5·10⁹ steps) is too slow. A single pass is enough.' },
    time: { optimal: ['n'], also: [] }, space: { optimal: ['1'], also: ['n'] },
    ideas: [{ id: 'ending', label: 'Track the best stretch ending at the current position', any: ['ending at', 'ends at', 'current', 'running', 'so far', 'best ending', 'cur'], required: true, review: 'What is the only information from earlier elements that matters for the next one?' }, { id: 'restart', label: 'Extend the stretch or start a new one', any: ['restart', 'start a new', 'start over', 'reset', 'drop', 'extend', 'discard', 'negative'], required: true, review: 'When is it better to abandon the previous stretch?' }, { id: 'single', label: 'One pass suffices', any: ['one pass', 'single pass', 'once', 'linear', 'o(n)', 'scan'], review: 'Why is it unnecessary to examine every stretch?' }],
    approach: 'Kadane’s idea: for each position keep the best sum of a stretch ending there, equal to max(value, previous + value); the answer is the maximum over positions. For products also keep the smallest product, because a negative can turn it into the largest.' },
  { id: 'brackets', title: 'Balanced brackets → fewest insertions', main: { template: 'balanced-brackets', params: { size: 200, stressSize: 200_000 } }, variation: { template: 'min-add-valid', params: { size: 200, stressSize: 100_000 }, twist: 'Only ( and ) appear now, and you must report how many to insert to repair the text.' },
    techniques: ['stack'], feasible: { maxClass: 'O(n log n)', why: 'With 200,000 characters, repeatedly deleting adjacent pairs (about O(n²)) is too slow; a single pass is needed.' },
    time: { optimal: ['n'], also: [] }, space: { optimal: ['n'], also: ['1'] },
    ideas: [{ id: 'stack', label: 'A stack (or counter) of unmatched openers', any: ['stack', 'counter', 'count of open', 'unmatched', 'open count', 'balance'], required: true, review: 'What do you need to remember about the text read so far?' }, { id: 'recent', label: 'A closer must match the most recent opener', any: ['most recent', 'last', 'top', 'latest', 'newest'], required: true, review: 'Why the newest and not the oldest opener?' }, { id: 'end', label: 'Nothing may be left unmatched at the end', any: ['empty', 'left over', 'leftover', 'remain', 'end'], review: 'What input leaves openers unmatched?' }],
    approach: 'Scan once, keeping a stack of open brackets (a counter suffices when only one kind exists). A closer with nothing to match is invalid (or needs one insertion); openers left at the end also need partners.' },
  { id: 'ranges', title: 'Many range sums → stretches with a given sum', main: { template: 'range-sums', params: { size: 200, range: 1000, stressSize: 150_000 } }, variation: { template: 'subarray-sum-k', params: { size: 200, range: 5, stressSize: 30_000 }, twist: 'Now count the stretches whose sum is exactly k, with negatives allowed.' },
    techniques: ['prefix-sum', 'hashing'], feasible: { maxClass: 'O(n log n)', why: 'With 150,000 numbers and 150,000 queries, adding up each range from scratch is about 10¹⁰ operations: far too slow. Precompute once, answer each query quickly.' },
    time: { optimal: ['n+q', 'n+m'], also: ['n'] }, space: { optimal: ['n'], also: [] },
    ideas: [{ id: 'prefix', label: 'Precompute running totals (prefix sums)', any: ['prefix', 'running', 'cumulative', 'precompute', 'running total'], required: true, review: 'What could you compute once that every query can reuse?' }, { id: 'subtract', label: 'A range sum is a difference of two prefix values', any: ['subtract', 'difference', 'minus', 'p[r', 'prefix[r', '- prefix', 'minus the'], required: true, review: 'How do two running totals give the sum between them?' }, { id: 'cost', label: 'The one-off preprocessing and the O(1) queries', any: ['o(1)', 'constant', 'once', 'o(n)', 'preprocess', 'precompute'], review: 'What do preprocessing and each query cost?' }],
    approach: 'Build prefix sums once (P[i] = sum of the first i numbers); each query is P[r + 1] − P[l]. For counting stretches, a stretch (i, j] has sum k when P[j] − P[i] = k, so keep a map of how often each prefix value has occurred.' },
];
const defById = (id: string): TrialDef => { const d = TRIALS.find((t) => t.id === id); if (!d) throw new HttpError(500, 'Corrupt trial'); return d; };

// ------------------------------------------------------------------ state
type Row = Record<string, unknown>;
interface RunRec { at: number; status: string; passed: number; total: number; stressMs: number | null; stressStatus: string | null; edgeFailed: string[]; edgeTotal: number; edgePassed: number }
interface Data {
  understand?: string; constraints?: { choice: string; text: string }; approach?: string; complexity?: { time: string; space: string }; justify?: string; adapt?: string;
  code: { implement?: string; variation?: string };
  runs: { implement: RunRec[]; variation: RunRec[] };
  stageStart: Record<string, number>; stageEnd: Record<string, number>;
}
const MIN = { understand: 20, constraints: 10, approach: 30, justify: 30, adapt: 20 };

function load(db: DatabaseSync, id: number): { row: Row; data: Data; def: TrialDef; params: { main: ChallengeParams; variation: ChallengeParams } } {
  const row = db.prepare('SELECT * FROM trials WHERE id = ?').get(id) as Row | undefined; if (!row) throw new HttpError(404, 'No such trial');
  const def = defById(String(row.trial_id)); const data = JSON.parse(String(row.data_json)) as Data;
  return { row, data, def, params: { main: clampParams(def.main.params), variation: clampParams(def.variation.params) } };
}
const save = (db: DatabaseSync, id: number, data: Data, stage?: Stage, extra?: { feedback?: unknown; finished?: boolean }) => {
  db.prepare('UPDATE trials SET data_json = ?, stage = COALESCE(?, stage), feedback_json = COALESCE(?, feedback_json), finished_at = COALESCE(?, finished_at) WHERE id = ?')
    .run(JSON.stringify(data), stage ?? null, extra?.feedback ? JSON.stringify(extra.feedback) : null, extra?.finished ? new Date().toISOString() : null, id);
};
const nextStage = (s: Stage): Stage => { const i = STAGES.indexOf(s as (typeof STAGES)[number]); return i >= 0 && i + 1 < STAGES.length ? STAGES[i + 1]! : 'done'; };

export function startTrial(db: DatabaseSync, seed = 1 + Math.floor(Math.random() * 2_000_000_000)): { id: number } {
  const open = db.prepare("SELECT id FROM trials WHERE finished_at IS NULL ORDER BY id DESC LIMIT 1").get() as { id: number } | undefined;
  if (open) return { id: open.id }; // finish or abandon the trial in progress first
  const last = new Map((db.prepare('SELECT trial_id, MAX(created_at) AS t FROM trials GROUP BY trial_id').all() as Row[]).map((r) => [String(r.trial_id), String(r.t)]));
  const def = [...TRIALS].sort((a, b) => (last.get(a.id) ?? '').localeCompare(last.get(b.id) ?? '') || a.id.localeCompare(b.id))[0]!; // never-done first, then the stalest
  const now = Date.now(); const data: Data = { code: {}, runs: { implement: [], variation: [] }, stageStart: { understand: now }, stageEnd: {} };
  const r = db.prepare("INSERT INTO trials(trial_id, seed, stage, data_json, created_at) VALUES(?,?,?,?,?)").run(def.id, seed, 'understand', JSON.stringify(data), new Date(now).toISOString());
  return { id: Number(r.lastInsertRowid) };
}

export function abandonTrial(db: DatabaseSync, id: number): void {
  const { row, data } = load(db, id); if (row.finished_at) throw new HttpError(409, 'This trial is already finished');
  save(db, id, data, 'abandoned', { finished: true });
}

function largestText(t: Template, p: ChallengeParams): string {
  const n = Math.min(t.stressMax, p.stressSize > 0 ? p.stressSize : Math.max(p.size * 20, 500));
  return `The largest test has size ${n.toLocaleString('en-US')}. Each test must finish in about 2 seconds (roughly 10⁸ simple operations per second).`;
}

export function trialView(db: DatabaseSync, id: number) {
  const { row, data, def, params } = load(db, id); const stage = String(row.stage) as Stage; const seed = Number(row.seed);
  const mainT = templateById(def.main.template), varT = templateById(def.variation.template);
  const idx = STAGES.indexOf(stage as (typeof STAGES)[number]); const finished = !!row.finished_at;
  const atLeast = (s: (typeof STAGES)[number]) => finished || idx >= STAGES.indexOf(s);
  return {
    id, stage, seed, startedAt: String(row.created_at), finishedAt: row.finished_at ? String(row.finished_at) : null, stages: STAGES,
    // the title and the technique stay hidden until the trial is over
    title: finished && stage === 'done' ? def.title : null,
    statement: statementOf(mainT, params.main), signature: mainT.starter.split('\n')[0]!.replace(/ \{$/, ''), constraintsText: largestText(mainT, params.main),
    complexityChoices: CHOICES,
    answers: { understand: data.understand ?? null, constraints: data.constraints ?? null, approach: data.approach ?? null, complexity: data.complexity ?? null, justify: data.justify ?? null, adapt: data.adapt ?? null },
    code: { implement: data.code.implement ?? mainT.starter, variation: data.code.variation ?? varT.starter },
    runs: { implement: data.runs.implement.length, variation: data.runs.variation.length },
    variation: atLeast('variation') ? { statement: statementOf(varT, params.variation), signature: varT.starter.split('\n')[0]!.replace(/ \{$/, ''), twist: def.variation.twist } : null,
    feedback: row.feedback_json ? JSON.parse(String(row.feedback_json)) : null,
    stageSeconds: Object.fromEntries(Object.entries(data.stageStart).map(([k, v]) => [k, Math.round(((data.stageEnd[k] ?? Date.now()) - v) / 1000)])),
  };
}

export function listTrials(db: DatabaseSync) {
  return (db.prepare('SELECT id, trial_id, stage, created_at, finished_at, feedback_json FROM trials ORDER BY id DESC LIMIT 50').all() as Row[]).map((r) => {
    const fb = r.feedback_json ? JSON.parse(String(r.feedback_json)) as { dimensions: { id: string; name: string; status: string }[] } : null;
    return { id: Number(r.id), stage: String(r.stage), startedAt: String(r.created_at), finishedAt: r.finished_at ? String(r.finished_at) : null, title: String(r.stage) === 'done' ? defById(String(r.trial_id)).title : null, dimensions: fb?.dimensions.map((d) => ({ id: d.id, name: d.name, status: d.status })) ?? null };
  });
}

// ------------------------------------------------------------------ actions
const need = (v: unknown, min: number, what: string): string => { const s = String(v ?? '').trim(); if (s.length < min) throw new HttpError(400, `${what} (at least ${min} characters).`); if (s.length > 6000) throw new HttpError(413, 'Too long (6,000 characters).'); return s; };

export async function answer(db: DatabaseSync, id: number, b: Record<string, unknown>): Promise<ReturnType<typeof trialView>> {
  const ctx = load(db, id); const { row, data } = ctx; const stage = String(row.stage) as Stage;
  if (row.finished_at) throw new HttpError(409, 'This trial is finished.');
  if (String(b.stage) !== stage) throw new HttpError(409, `The trial is at the "${stage}" step; earlier answers are locked and later steps are not open yet.`);
  const now = Date.now();
  switch (stage) {
    case 'understand': data.understand = need(b.text, MIN.understand, 'Restate the problem: what goes in, what must come out'); break;
    case 'constraints': { if (!(CHOICES as readonly string[]).includes(String(b.choice))) throw new HttpError(400, 'Pick one of the listed classes.'); data.constraints = { choice: String(b.choice), text: need(b.text, MIN.constraints, 'Explain what the limits imply') }; break; }
    case 'approach': data.approach = need(b.text, MIN.approach, 'Describe your approach before coding'); break;
    case 'implement': { if (b.action !== 'finish') throw new HttpError(400, 'Use Run to test your code, then finish this step.'); if (!data.runs.implement.length) throw new HttpError(409, 'Run your code at least once before moving on.'); break; }
    case 'complexity': { const time = need(b.time, 1, 'State the time complexity'), space = need(b.space, 1, 'State the space complexity'); data.complexity = { time, space }; break; }
    case 'justify': data.justify = need(b.text, MIN.justify, 'Justify your design: why this approach, and what did you trade away'); break;
    case 'variation': {
      if (b.action !== 'finish') throw new HttpError(400, 'Write how you adapted your approach, run your code, then finish.');
      data.adapt = need(b.adapt, MIN.adapt, 'Describe how you adapted your approach'); if (!data.runs.variation.length) throw new HttpError(409, 'Run your code at least once before finishing.');
      break;
    }
    default: throw new HttpError(409, 'Nothing to answer');
  }
  data.stageEnd[stage] = now;
  const ns = nextStage(stage);
  if (ns === 'done') { const feedback = await buildFeedback(ctx.def, ctx.params, data, seed(row)); save(db, id, data, 'done', { feedback, finished: true }); return trialView(db, id); }
  data.stageStart[ns] = now; save(db, id, data, ns); return trialView(db, id);
}
const seed = (row: Row) => Number(row.seed);

export function setCode(db: DatabaseSync, id: number, code: string): void {
  const { row, data } = load(db, id); const stage = String(row.stage);
  if (stage !== 'implement' && stage !== 'variation') throw new HttpError(409, 'Code can only be edited during the implementation steps');
  if (code.length > 100_000) throw new HttpError(413, 'Source code too large'); data.code[stage] = code; save(db, id, data);
}

export interface TrialRunOut { result: RunResult; run: number }
export async function runCode(db: DatabaseSync, id: number, code: string, language: Language, limits?: { perTestMs: number }): Promise<TrialRunOut> {
  const { row, data, def, params } = load(db, id); const stage = String(row.stage);
  if (stage !== 'implement' && stage !== 'variation') throw new HttpError(409, 'Code can only be run during the implementation steps');
  if (code.length > 100_000) throw new HttpError(413, 'Source code too large');
  data.code[stage] = code; save(db, id, data); // never lose the code, whatever happens next
  const t = templateById(stage === 'implement' ? def.main.template : def.variation.template); const p = stage === 'implement' ? params.main : params.variation;
  const suite = buildSuite(t, seed(row), p);
  const result = await runChallenge(t, suite, code, language, limits);
  if (result.status !== 'INTERNAL_ERROR') { // infrastructure failures are not attempts
    data.runs[stage].push(recOf(result, suite.names));
    save(db, id, data);
  }
  // no Detective, no hints: the raw result only
  return { result, run: data.runs[stage].length };
}

function recOf(r: RunResult, names: string[]): RunRec {
  const idxStress = names.findIndex((n) => n.startsWith('stress'));
  const edge = names.map((n, i) => ({ n, i })).filter((x) => !/^(small|medium|stress)/.test(x.n));
  const st = idxStress >= 0 ? r.results[idxStress] : undefined;
  return { at: Date.now(), status: r.status, passed: r.passed, total: r.total, stressMs: st?.durationMs ?? null, stressStatus: st?.status ?? null, edgeTotal: edge.length, edgePassed: edge.filter((x) => r.results[x.i]?.status === 'passed').length, edgeFailed: edge.filter((x) => r.results[x.i]?.status !== 'passed').map((x) => x.n) };
}

// ------------------------------------------------------------------ feedback
export type Status = 'strong' | 'partial' | 'weak' | 'not shown';
export interface Dimension { id: string; name: string; status: Status; facts: string[]; next: string }

const SHORT = (s: ComplexityVerdict) => ({ optimal: 'matches the reference solution', 'valid-alternative': 'valid for a different approach', mismatch: 'does not match', missing: 'missing' }[s]);

async function buildFeedback(def: TrialDef, params: { main: ChallengeParams; variation: ChallengeParams }, data: Data, sd: number) {
  const mainT = templateById(def.main.template), varT = templateById(def.variation.template);
  const mainRuns = data.runs.implement, varRuns = data.runs.variation; const lastMain = mainRuns[mainRuns.length - 1], lastVar = varRuns[varRuns.length - 1];
  const dims: Dimension[] = [];

  // 1. correctness
  const acc = lastMain?.status === 'ACCEPTED'; const frac = lastMain ? lastMain.passed / Math.max(1, lastMain.total) : 0;
  const firstAcc = mainRuns.findIndex((r) => r.status === 'ACCEPTED');
  dims.push({ id: 'correctness', name: 'Correctness', status: acc ? 'strong' : frac >= 0.7 ? 'partial' : 'weak', facts: [lastMain ? `Final run: ${lastMain.passed}/${lastMain.total} tests (${lastMain.status.replaceAll('_', ' ').toLowerCase()}).` : 'No run was made.', `${mainRuns.length} run(s)${firstAcc >= 0 ? `; first fully passing run was number ${firstAcc + 1}` : ''}.`], next: acc ? 'Done. Try a harder trial.' : 'Compare your failing tests below with the reference approach, then retry a similar problem.' });

  // 2. independent reasoning
  const named = detectPatterns(data.approach ?? '').some((p) => def.techniques.includes(p));
  const beforeCoding = true; // enforced by the step order: the approach is locked before the implementation step opens
  const ctxOk = data.constraints?.choice === def.feasible.maxClass;
  dims.push({ id: 'reasoning', name: 'Independent reasoning', status: named && ctxOk ? 'strong' : named || ctxOk ? 'partial' : 'weak', facts: ['No hints, Coach or Detective were available.', `Plan written before coding: ${beforeCoding ? 'yes (enforced)' : 'no'}.`, `Named a suitable technique in the plan: ${named ? 'yes' : 'no'}.`, `Read the constraints correctly (slowest feasible class ${def.feasible.maxClass}): ${ctxOk ? 'yes' : `no, you chose ${data.constraints?.choice ?? '—'}`}.`], next: named ? 'Keep planning before coding.' : `Practise recognising the technique in the Pattern Trainer. ${def.feasible.why}` });

  // 3. efficiency (needs a passing solution; compared with the reference measured now on the same machine)
  let eff: Dimension;
  if (lastMain && lastMain.status !== 'ACCEPTED') eff = { id: 'efficiency', name: 'Algorithmic efficiency', status: 'not shown', facts: ['Efficiency is only judged for a correct solution: a wrong program can pass the large case by chance.'], next: 'Fix correctness first.' };
  else if (!lastMain || lastMain.stressStatus === null) eff = { id: 'efficiency', name: 'Algorithmic efficiency', status: 'not shown', facts: ['This test suite had no large-input case, or no run was made.'], next: '' };
  else if (lastMain.stressStatus === 'timeout') eff = { id: 'efficiency', name: 'Algorithmic efficiency', status: 'weak', facts: ['The large input timed out.', def.feasible.why], next: 'Estimate the number of operations for the largest input before coding.' };
  else if (lastMain.stressStatus !== 'passed') eff = { id: 'efficiency', name: 'Algorithmic efficiency', status: 'not shown', facts: [`The large input did not pass (${lastMain.stressStatus}), so its speed says nothing yet.`], next: 'Fix correctness first.' };
  else {
    const ref = await runChallenge(mainT, buildSuite(mainT, sd, params.main), mainT.ref, 'typescript'); const refMs = ref.results.find((r) => r.name?.startsWith('stress'))?.durationMs ?? 0;
    const ratio = refMs >= 0.05 ? (lastMain.stressMs ?? 0) / refMs : null;
    eff = { id: 'efficiency', name: 'Algorithmic efficiency', status: ratio === null || ratio < 5 ? 'strong' : ratio < 25 ? 'partial' : 'weak', facts: [`Large input passed in ${(lastMain.stressMs ?? 0).toFixed(1)} ms.`, ratio === null ? 'The reference was too fast to compare reliably.' : `About ${ratio.toFixed(1)}× the reference solution’s time on this machine (timings are noisy; only large differences mean something).`], next: ratio !== null && ratio >= 5 ? 'Your solution is correct but does more work than necessary. Compare with the reference approach.' : 'Efficient for the given limits.' };
  }
  dims.push(eff);

  // 4. edge cases
  dims.push(lastMain && lastMain.edgeTotal > 0 ? { id: 'edges', name: 'Edge-case handling', status: lastMain.edgePassed === lastMain.edgeTotal ? 'strong' : lastMain.edgePassed >= lastMain.edgeTotal / 2 ? 'partial' : 'weak', facts: [`${lastMain.edgePassed} of ${lastMain.edgeTotal} edge-case tests passed.`, ...(lastMain.edgeFailed.length ? [`Failed: ${lastMain.edgeFailed.join(', ')}.`] : [])], next: lastMain.edgeFailed.length ? 'Before coding, list the empty, single-element and duplicate inputs and walk each through your plan.' : 'All edge cases handled.' } : { id: 'edges', name: 'Edge-case handling', status: 'not shown', facts: ['No run was made.'], next: '' });

  // 5. complexity analysis
  const tv = judgeComplexity(data.complexity?.time ?? '', def.time.optimal, def.time.also), sv = judgeComplexity(data.complexity?.space ?? '', def.space.optimal, def.space.also);
  const good = (v: ComplexityVerdict) => v === 'optimal' ? 2 : v === 'valid-alternative' ? 1 : 0;
  dims.push({ id: 'complexity', name: 'Complexity analysis', status: good(tv) + good(sv) >= 4 ? 'strong' : good(tv) + good(sv) >= 2 ? 'partial' : 'weak', facts: [`Time “${data.complexity?.time ?? ''}”: ${SHORT(tv)} (reference: O(${def.time.optimal[0]})).`, `Space “${data.complexity?.space ?? ''}”: ${SHORT(sv)} (reference: O(${def.space.optimal[0]})).`], next: tv === 'mismatch' || sv === 'mismatch' ? 'Count how often the innermost statement runs and what grows in memory, then compare with the Complexity Lab.' : tv === 'valid-alternative' || sv === 'valid-alternative' ? 'Your statement is correct for the approach you describe, but the intended solution is better. Compare with the reference approach below.' : 'Good.' });

  // 6. explanation quality
  const ex: Assessment = assessIdeas(def.ideas, data.justify ?? '', def.techniques);
  const reqTotal = ex.checks.filter((c) => c.required).length, reqOk = ex.checks.filter((c) => c.required && c.ok).length;
  dims.push({ id: 'explanation', name: 'Explanation quality', status: ex.complete ? 'strong' : reqOk >= reqTotal / 2 ? 'partial' : 'weak', facts: ex.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.label}`), next: ex.review[0]?.label ?? 'Good.' });

  // 7. transfer
  const vFrac = lastVar ? lastVar.passed / Math.max(1, lastVar.total) : 0;
  dims.push(lastVar ? { id: 'transfer', name: 'Transfer to a variation', status: lastVar.status === 'ACCEPTED' ? 'strong' : vFrac >= 0.7 ? 'partial' : 'weak', facts: [`Variation: ${lastVar.passed}/${lastVar.total} tests (${lastVar.status.replaceAll('_', ' ').toLowerCase()}).`, `Twist: ${def.variation.twist}`, `Your adaptation: ${data.adapt ?? ''}`], next: lastVar.status === 'ACCEPTED' ? 'You carried the idea over to a new problem.' : 'Ask: which part of my solution assumed the original problem? What changes?' } : { id: 'transfer', name: 'Transfer to a variation', status: 'not shown', facts: ['The variation was not attempted.'], next: '' });

  // post-trial detail: findings for the final code and the reference solutions
  const findingsFor = async (t: Template, p: ChallengeParams, code: string | undefined): Promise<Finding[]> => {
    if (!code) return []; const suite = buildSuite(t, sd, p); const run = await runChallenge(t, suite, code, 'typescript'); return run.status === 'ACCEPTED' ? [] : diagnose({ code, spec: suite.spec, run });
  };
  const detail = { mainFindings: await findingsFor(mainT, params.main, data.code.implement), variationFindings: await findingsFor(varT, params.variation, data.code.variation) };
  const seconds = Object.fromEntries(Object.entries(data.stageStart).map(([k, v]) => [k, Math.round(((data.stageEnd[k] ?? Date.now()) - v) / 1000)]));
  return {
    // NOTE: no overall score on purpose; the dimensions answer different questions
    dimensions: dims, note: 'Each dimension answers a different question, so they are not added up. A trial can show strong correctness with a weak explanation, and that is useful to know.',
    reveal: { title: def.title, approach: def.approach, techniques: def.techniques, mainReference: mainT.ref, variationReference: varT.ref, variationStatement: statementOf(varT, params.variation) },
    detail, seconds, answers: { understand: data.understand, constraints: data.constraints, approach: data.approach, complexity: data.complexity, justify: data.justify, adapt: data.adapt }, codes: data.code,
  };
}

/** Learner-model evidence from finished trials. */
export function trialEvidence(db: DatabaseSync): { skill: string; value: number; weight: number; at: string; note: string }[] {
  const out: { skill: string; value: number; weight: number; at: string; note: string }[] = [];
  for (const r of db.prepare("SELECT trial_id, seed, data_json, finished_at FROM trials WHERE stage = 'done'").all() as Row[]) {
    const def = defById(String(r.trial_id)); const data = JSON.parse(String(r.data_json)) as Data; const at = String(r.finished_at);
    const sc = (runs: RunRec[]) => { const l = runs[runs.length - 1]; return l ? (l.status === 'ACCEPTED' ? 1 : 0.8 * (l.passed / Math.max(1, l.total))) : 0; };
    out.push({ skill: templateById(def.main.template).skill, value: sc(data.runs.implement), weight: 1.5, at, note: `Wizard Trial (unfamiliar problem, no help)` });
    out.push({ skill: templateById(def.variation.template).skill, value: sc(data.runs.variation), weight: 1, at, note: `Wizard Trial variation` });
  }
  return out;
}
