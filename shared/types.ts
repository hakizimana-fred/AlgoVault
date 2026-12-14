// Types shared by the UI, the local API service and the catalog.

export type Difficulty = 'Easy' | 'Medium' | 'Hard';

export const TOPICS = [
  'Arrays and Hashing',
  'Two Pointers',
  'Sliding Window',
  'Stacks and Queues',
  'Binary Search',
  'Linked Lists',
  'Trees and Binary Search Trees',
  'Heaps and Priority Queues',
  'Backtracking',
  'Tries',
  'Graphs',
  'Intervals and Greedy Algorithms',
  'Dynamic Programming',
  'Bit Manipulation and Math',
  'Advanced Mixed Problems',
] as const;
export type Topic = (typeof TOPICS)[number];

/** Required number of problems per topic. */
export const TOPIC_QUOTA: Record<Topic, number> = {
  'Arrays and Hashing': 20,
  'Two Pointers': 12,
  'Sliding Window': 12,
  'Stacks and Queues': 12,
  'Binary Search': 12,
  'Linked Lists': 12,
  'Trees and Binary Search Trees': 24,
  'Heaps and Priority Queues': 8,
  Backtracking: 12,
  Tries: 4,
  Graphs: 18,
  'Intervals and Greedy Algorithms': 12,
  'Dynamic Programming': 24,
  'Bit Manipulation and Math': 8,
  'Advanced Mixed Problems': 10,
};

/** How a JSON test value is turned into a real argument before calling the solution. */
export type InputAdapter =
  | 'list' // number[] -> ListNode chain
  | 'listCycle' // [values, pos] -> ListNode chain whose tail links to index pos (-1 = none)
  | 'randomList' // [[val, randomIndex|null], ...] -> node chain with random pointers
  | 'tree' // level-order array with nulls -> TreeNode
  | 'graph' // adjacency list (1-indexed) -> Node with neighbors
  | 'badVersion' // number -> predicate (v) => v >= bad  (stands in for LeetCode's global isBadVersion API)
  | `nodeOf:${number}`; // value -> node with that value inside the tree/list built for param N

/** How a returned value is turned back into JSON for comparison. */
export type OutputAdapter = 'list' | 'randomList' | 'tree' | 'nodeVal' | 'graph';

export type Comparator =
  | 'exact' // deep equality
  | 'unordered' // outer array compared as a multiset; inner order matters (e.g. permutations)
  | 'unorderedDeep' // outer array AND every inner array compared as multisets (e.g. 3Sum triplets, subsets)
  | 'float' // numbers compared with tolerance (default 1e-5)
  | 'custom'; // named checker in the harness

export interface ParamSpec {
  name: string;
  type: string;
  adapter?: InputAdapter;
}

export interface ProblemSpec {
  /** 'function': call fn(...args). 'design': class named fn driven by {ops,args}. 'codec': deserialize(serialize(tree)) must equal the tree. */
  kind: 'function' | 'design' | 'codec';
  /** codec: name of the second function (deserialize) */
  fn2?: string;
  /** design: adapters applied to the constructor arguments (e.g. a tree for BSTIterator) */
  ctorAdapters?: (InputAdapter | undefined)[];
  /** function name, or class name for design problems */
  fn: string;
  params: ParamSpec[];
  returns: { type: string; adapter?: OutputAdapter };
  compare: Comparator;
  /** name of a custom checker (compare === 'custom') */
  checker?: string;
  /** when set, the function mutates this argument index in place and that argument is compared */
  inplace?: number;
  /** with `inplace`: compare [returnValue, arg.slice(0, returnValue)] (e.g. "remove duplicates", returns new length) */
  prefixOfReturn?: boolean;
  /** tolerance for 'float' */
  epsilon?: number;
}

export interface TestCase {
  name?: string;
  /** function: array of args. design: { ops: string[], args: unknown[][] } */
  input: unknown;
  expected: unknown;
  /** custom input: just run it and show the output */
  noExpected?: boolean;
}

export interface CatalogProblem {
  id: number;
  title: string;
  slug: string;
  url: string;
  difficulty: Difficulty;
  topic: Topic;
  patterns: string[];
  /** 'unverified' = id/title/difficulty written from memory, not cross-checked against an authorized index */
  metadata: 'verified' | 'unverified';
  /** LeetCode Premium problem: the official statement requires a subscription. */
  premium?: boolean;
}

export interface ProblemContent {
  /** Short, independently authored summary (not LeetCode's statement). */
  summary: string;
  /** Imported, user-authorized statement (markdown). Optional. */
  statement?: string;
  hints: string[];
  constraints?: string[];
  spec: ProblemSpec;
  starter: string;
  tests: TestCase[];
}

export interface Limits {
  perTestMs: number;
  totalMs: number;
  memoryMb: number;
  outputKb: number;
}

export const DEFAULT_LIMITS: Limits = { perTestMs: 2000, totalMs: 15000, memoryMb: 256, outputKb: 64 };

export type TestStatus = 'passed' | 'failed' | 'error' | 'timeout' | 'skipped' | 'ran'; // 'ran' = custom input, no expected value

export interface TestResult {
  index: number;
  name?: string;
  status: TestStatus;
  input: unknown;
  expected?: unknown;
  actual?: unknown;
  error?: string;
  stdout?: string;
  durationMs?: number;
}

export interface Diagnostic {
  severity: 'error' | 'warning';
  line: number;
  column: number;
  message: string;
  code?: number;
}

export type RunStatus =
  | 'ACCEPTED'
  | 'WRONG_ANSWER'
  | 'RUNTIME_ERROR'
  | 'COMPILE_ERROR'
  | 'TIME_LIMIT_EXCEEDED'
  | 'MEMORY_LIMIT_EXCEEDED'
  | 'OUTPUT_LIMIT_EXCEEDED'
  | 'INTERNAL_ERROR';

export interface RunResult {
  status: RunStatus;
  passed: number;
  total: number;
  results: TestResult[];
  diagnostics: Diagnostic[];
  /** Sum of per-test measured durations (ms) – real hrtime measurements, not LeetCode runtime. */
  totalDurationMs?: number;
  wallMs: number;
  isolation: string;
  message?: string;
  stdout?: string;
}

export const LANGUAGES = ['typescript', 'javascript', 'python'] as const;
export type Language = (typeof LANGUAGES)[number];
export const LANGUAGE_LABEL: Record<Language, string> = { typescript: 'TypeScript', javascript: 'JavaScript', python: 'Python' };
export const LANGUAGE_SHORT: Record<Language, string> = { typescript: 'TS', javascript: 'JS', python: 'PY' };

// ---------- Wrong Answer Detective ----------
export type Confidence = 'certain' | 'likely' | 'possible';
export type FindingKind = 'infrastructure' | 'syntax' | 'runtime' | 'wrong-answer' | 'performance' | 'static';

/** One diagnosis. Revealed progressively in the UI: symptom -> hint (a question) -> detail. */
export interface Finding {
  /** stable rule id, e.g. 'off-by-one-result' */
  rule: string;
  kind: FindingKind;
  /** concept the mistake belongs to; feeds the weakness analyzer */
  category: string;
  confidence: Confidence;
  /** what was observed (facts only) */
  symptom: string;
  /** the concrete data this finding is based on */
  evidence: string[];
  /** a guiding question, not an answer */
  hint: string;
  /** fuller explanation and next debugging step */
  detail: string;
  /** test indices the finding is based on */
  tests?: number[];
  /** 1-based source line, when the finding points at code */
  line?: number;
}
