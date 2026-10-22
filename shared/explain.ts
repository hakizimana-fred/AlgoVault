import { detectPatterns } from './patterns.ts';

// Explanation check: did the learner's own-words explanation cover the key ideas? This is a keyword check, not
// understanding detection, so it says what it looked for and never pretends to grade quality.

export interface Idea { id: string; label: string; any: string[]; required?: boolean; review: string }

const IDEAS: Record<number, Idea[]> = {
  1: [
    { id: 'complement', label: 'The partner of each number is target − number', any: ['complement', 'target -', 'target minus', 'target −', 'difference', 'partner', 'other number', 'need'], required: true, review: 'Coach step 4–6: work one example by hand and ask what value would complete the sum.' },
    { id: 'lookup', label: 'A map/set answers “have I seen it?” quickly', any: ['map', 'hash', 'dictionary', 'dict', 'seen', 'lookup', 'look up', 'set of'], required: true, review: 'Pattern Trainer → hashing, or the hashing guide in the Coach.' },
    { id: 'order', label: 'Why it is enough to look only at earlier elements', any: ['earlier', 'already seen', 'previous', 'before', 'so far', 'visited', 'second element', 'later one'], review: 'Think: when the pair (i, j) is processed, which of the two is looked up and which is stored?' },
  ],
  3: [
    { id: 'window', label: 'A window over the string', any: ['window', 'sliding'], required: true, review: 'Pattern guide: sliding window.' },
    { id: 'dup', label: 'What happens on a repeated character', any: ['duplicate', 'repeat', 'again', 'twice', 'already in', 'already seen', 'seen'], required: true, review: 'Trace "abcabcbb" by hand and note when the window must change.' },
    { id: 'left', label: 'How the left edge moves', any: ['left', 'shrink', 'advance', 'start of the window', 'move the start', 'jump'], review: 'What invariant does the window keep? (no repeated characters inside)' },
  ],
  20: [
    { id: 'stack', label: 'A stack of unmatched openers', any: ['stack'], required: true, review: 'Pattern guide: stack.' },
    { id: 'recent', label: 'A closer must match the most recent opener', any: ['most recent', 'last', 'top', 'latest', 'newest'], required: true, review: 'Why newest and not oldest? Try "([)]".' },
    { id: 'end', label: 'The stack must be empty at the end', any: ['empty', 'leftover', 'left over', 'remain', 'unmatched'], review: 'What input makes the stack non-empty at the end? ("(((")' },
  ],
  56: [
    { id: 'sort', label: 'Sorting by start first', any: ['sort'], required: true, review: 'Pattern Trainer → intervals.' },
    { id: 'overlap', label: 'How overlap is detected and merged', any: ['overlap', 'merge', 'extend', 'max', 'end of the last', 'start is'], required: true, review: 'Draw three intervals on a line and decide when two must merge.' },
    { id: 'last', label: 'Only the last merged interval matters', any: ['last', 'previous', 'current', 'most recent', 'top'], review: 'After sorting, why can an interval only overlap the one just merged?' },
  ],
  70: [
    { id: 'recurrence', label: 'The count for n comes from the previous two', any: ['previous two', 'n-1', 'n - 1', 'n−1', 'two steps', 'one step', 'sum of', 'fibonacci', 'last move'], required: true, review: 'Recursion & DP lab → DP tables → Climbing stairs.' },
    { id: 'base', label: 'The base cases', any: ['base', 'dp[0]', 'dp[1]', 'first two', 'n = 1', 'n=1', 'start with'], required: true, review: 'What are the answers for 1 and 2 stairs, and why can they not come from the recurrence?' },
    { id: 'reuse', label: 'Why results are stored/reused', any: ['store', 'memo', 'table', 'overlap', 'repeat', 'reuse', 'cache', 'only once'], review: 'Recursion & DP lab → Memoization vs plain.' },
  ],
  104: [
    { id: 'recursion', label: 'The depth is defined through the children', any: ['recurs', 'call itself', 'children', 'child', 'subtree', 'left and right'], required: true, review: 'Pattern guide: tree recursion.' },
    { id: 'max', label: 'Take the larger of the two subtrees (+ 1)', any: ['max', 'larger', 'deeper', 'longest', 'bigger', '+ 1', 'plus one', 'add one'], required: true, review: 'What is the depth if the left subtree has depth 2 and the right 5?' },
    { id: 'base', label: 'The empty-tree base case', any: ['null', 'empty', 'none', 'base', 'no node', 'nothing'], review: 'What is the depth of an empty tree, and why?' },
  ],
  121: [
    { id: 'min', label: 'Track the lowest price so far', any: ['minimum', 'lowest', 'cheapest', 'min price', 'smallest', 'min so far'], required: true, review: 'For a fixed sell day, which buy day is always best?' },
    { id: 'profit', label: 'Profit = today’s price − lowest so far, keep the best', any: ['profit', 'difference', 'sell', 'subtract', 'best'], required: true, review: 'Coach step 6: why does the brute force repeat work?' },
    { id: 'pass', label: 'A single pass is enough', any: ['one pass', 'single pass', 'once', 'scan', 'o(n)', 'as we go', 'linear'], review: 'Complexity Lab → Learn.' },
  ],
  200: [
    { id: 'traverse', label: 'A traversal that explores connected land', any: ['dfs', 'bfs', 'flood', 'traverse', 'explore', 'depth', 'breadth', 'recursive'], required: true, review: 'Pattern guide: graph traversal.' },
    { id: 'visited', label: 'Cells are marked visited so an island is counted once', any: ['visited', 'mark', 'sink', 'set to 0', 'turn it into water', 'seen'], required: true, review: 'What would happen without marking? Trace a 2×2 block of land.' },
    { id: 'count', label: 'One count per newly discovered island', any: ['count', 'increment', 'each time', 'new island', 'start of'], review: 'When exactly is the counter increased?' },
  ],
  206: [
    { id: 'pointers', label: 'prev / current / next pointers', any: ['prev', 'previous', 'pointer', 'next'], required: true, review: 'Pattern guide: linked-list pointers.' },
    { id: 'save', label: 'Save next before overwriting it', any: ['save', 'store', 'temp', 'before', 'lose', 'remember'], required: true, review: 'Draw three nodes and run the loop by hand: what is lost without the saved pointer?' },
    { id: 'loop', label: 'One pass over the nodes', any: ['iterate', 'loop', 'walk', 'one by one', 'each node', 'while', 'o(n)'], review: 'Complexity: how many times is each node visited?' },
  ],
  704: [
    { id: 'halve', label: 'Each step halves the range', any: ['half', 'middle', 'mid', 'halve', 'divide', 'discard'], required: true, review: 'Pattern guide: binary search.' },
    { id: 'sorted', label: 'It works because the array is sorted', any: ['sorted', 'order', 'ascending'], required: true, review: 'What breaks if the array is not sorted?' },
    { id: 'bounds', label: 'The low/high boundaries and how they move', any: ['low', 'high', 'left', 'right', 'lo', 'hi', 'range', 'boundary', 'mid + 1', 'mid - 1', 'mid+1', 'mid-1'], review: 'Coach step 9, and the binary-search boundary diagnostic questions.' },
  ],
};
export const AUTHORED_EXPLANATION_PROBLEMS = Object.keys(IDEAS).map(Number);

export interface Check { id: string; label: string; ok: boolean; kind: 'idea' | 'general'; required: boolean }
export interface Assessment { checks: Check[]; complete: boolean; missing: string[]; review: { label: string; href: string }[]; authored: boolean; words: number }

const has = (t: string, words: string[]) => words.some((w) => t.includes(w));
const norm = (s: string) => s.toLowerCase().replace(/[−–—]/g, '-').replace(/\s+/g, ' ');

export function assessExplanation(problemId: number, text: string, relevantPatternIds: string[] = []): Assessment {
  return assessIdeas(IDEAS[problemId], text, relevantPatternIds, `#/problem/${problemId}`);
}

/** The same check for any list of key ideas (used by Wizard Trials, whose problems are not in the catalog). */
export function assessIdeas(ideas: Idea[] | undefined, text: string, relevantPatternIds: string[] = [], base = '#/'): Assessment {
  const problemId = 0;
  const t = norm(text); const words = t.split(' ').filter(Boolean).length;
  const checks: Check[] = []; const review: Assessment['review'] = [];
  for (const i of ideas ?? []) { const ok = has(t, i.any.map(norm)); checks.push({ id: i.id, label: i.label, ok, kind: 'idea', required: !!i.required }); if (!ok) review.push({ label: i.review, href: base }); }
  if (!ideas && relevantPatternIds.length) { const mentioned = detectPatterns(text); const ok = mentioned.some((m) => relevantPatternIds.includes(m)); checks.push({ id: 'technique', label: 'Names the technique used', ok, kind: 'idea', required: true }); if (!ok) review.push({ label: 'Name the technique in your explanation. The Coach pattern guide for this problem lists how to recognise it.', href: base }); }
  const gen: [string, string, boolean, string, string][] = [
    ['length', 'Long enough to explain the idea (about 25+ words)', words >= 25, 'Say more: what does the algorithm do, step by step, and why is that enough?', base],
    ['why', 'Says why it is correct, not just what it does', has(t, ['because', 'so that', 'since', 'therefore', 'guarantee', 'invariant', 'which means', 'that means', 'this ensures', 'this way']), 'Add a “because”: what fact makes the algorithm return the right answer?', base],
    ['complexity', 'States the time and space cost', /o\(|linear|quadratic|logarithmic|constant|n log/.test(t), 'State the time and space complexity and justify each in a sentence.', '#/complexity'],
    ['edges', 'Mentions an edge case', has(t, ['empty', 'single', 'one element', 'duplicate', 'negative', 'zero', 'null', 'edge', 'corner', 'no solution', 'not found']), 'Which unusual input could break it (empty, one element, duplicates)?', base],
  ];
  for (const [id, label, ok, adv, href] of gen) { checks.push({ id, label, ok, kind: 'general', required: id === 'length' || id === 'why' }); if (!ok) review.push({ label: adv, href }); }
  const missing = checks.filter((c) => !c.ok).map((c) => c.label);
  const complete = checks.filter((c) => c.required).every((c) => c.ok);
  void problemId;
  return { checks, complete, missing, review: review.slice(0, 4), authored: !!ideas, words };
}
