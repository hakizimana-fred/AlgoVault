import type { Skill } from './model.ts';

export interface DiagQuestion { id: string; stage: 1 | 2 | 3 | 4; skill: Skill; question: string; code?: string; options: string[]; answer: number; explanation: string }

/** Authored for AlgoVault. Every answer was checked by hand (and the code questions by executing them, see tests/diagnostic.test.ts). */
export const QUESTIONS: DiagQuestion[] = [
  { id: 'trace-vars', stage: 1, skill: 'debugging', question: 'What does this print?', code: 'let x = 5;\nx = x + 2;\nconsole.log(x * 2);', options: ['10', '12', '14', '7'], answer: 2, explanation: 'x becomes 7, then 7 × 2 = 14. Following the value of each variable line by line is the basis of debugging.' },
  { id: 'string-plus', stage: 1, skill: 'edge-case reasoning', question: 'What does this print?', code: 'console.log("5" + 3, 5 + 3);', options: ['8 8', '53 8', '53 53', '8 53'], answer: 1, explanation: '+ with a string concatenates ("5" + 3 is "53"); with two numbers it adds.' },
  { id: 'loop-sum', stage: 1, skill: 'array traversal', question: 'What does this print?', code: 'const a = [3, 1, 4];\nlet s = 0;\nfor (let i = 0; i < a.length; i++) s += a[i] * i;\nconsole.log(s);', options: ['8', '9', '12', '3'], answer: 1, explanation: '3×0 + 1×1 + 4×2 = 9.' },
  { id: 'loop-count', stage: 1, skill: 'array traversal', question: 'How many times does the body of this loop run?', code: 'for (let i = 2; i < 10; i += 3) { /* body */ }', options: ['2', '3', '4', '8'], answer: 1, explanation: 'i takes the values 2, 5, 8, then 11 stops the loop: 3 iterations.' },
  { id: 'out-of-range', stage: 1, skill: 'edge-case reasoning', question: 'What does [10, 20, 30][3] evaluate to?', options: ['30', 'null', 'undefined', 'It throws an error'], answer: 2, explanation: 'Valid indices are 0…2. Reading past the end gives undefined (it does not throw); using that value later is what usually breaks.' },
  { id: 'missing-return', stage: 1, skill: 'debugging', question: 'What does this print?', code: 'function double(a) {\n  a.map((x) => x * 2);\n}\nconsole.log(double([1, 2]));', options: ['[2, 4]', '[1, 2]', 'undefined', 'It throws an error'], answer: 2, explanation: 'The function never returns anything, so the call evaluates to undefined. map returns a new array, but nobody returns it.' },
  { id: 'seen-before', stage: 2, skill: 'hash-map operations', question: 'You must repeatedly ask "have I seen this value before?" while scanning n numbers. Which choice gives O(1) average time per question?', options: ['Keep an array and call includes', 'Keep a Set and call has', 'Sort the numbers first and scan them', 'Use a nested loop'], answer: 1, explanation: 'A Set (hash table) answers membership in O(1) on average. includes and nested loops are O(n) per question.' },
  { id: 'list-reverse', stage: 2, skill: 'pointer manipulation', question: 'Which sequence correctly reverses a singly linked list in place, one node at a time? (cur starts at head, prev at null)', options: ['cur.next = prev; prev = cur; cur = cur.next', 'next = cur.next; cur.next = prev; prev = cur; cur = next', 'prev = cur; cur.next = prev; cur = cur.next', 'next = cur.next; prev = cur; cur.next = prev; cur = next'], answer: 1, explanation: 'Save next first (you are about to overwrite cur.next), rewire cur.next to prev, then advance prev and cur. In option 1, after cur.next = prev, cur.next no longer leads to the rest of the list.' },
  { id: 'bst-inorder', stage: 2, skill: 'tree traversal', question: 'Insert 5, 3, 7, 2, 4 into an empty binary search tree. What is the in-order traversal?', options: ['5 3 7 2 4', '2 3 4 5 7', '2 4 3 7 5', '5 3 2 4 7'], answer: 1, explanation: 'In-order visits left subtree, node, right subtree; for a BST that is sorted order.' },
  { id: 'bfs-order', stage: 3, skill: 'graph traversal', question: 'Graph edges (undirected): A–B, A–C, B–D, C–D. Visiting neighbours in alphabetical order, what is the BFS order from A?', options: ['A B D C', 'A B C D', 'A C B D', 'A D B C'], answer: 1, explanation: 'BFS visits by distance: A first, then its neighbours B and C, then D.' },
  { id: 'complexity-nested', stage: 3, skill: 'complexity analysis', question: 'What is the time complexity of this function?', code: 'function f(a) {\n  let c = 0;\n  for (const x of a)\n    for (const y of a)\n      if (x < y) c++;\n  return c;\n}', options: ['O(n)', 'O(n log n)', 'O(n²)', 'O(2ⁿ)'], answer: 2, explanation: 'The inner loop runs n times for each of the n outer iterations.' },
  { id: 'complexity-double', stage: 3, skill: 'complexity analysis', question: 'An O(n²) algorithm takes 1 second for n = 1,000. Roughly how long for n = 2,000?', options: ['2 seconds', '4 seconds', '8 seconds', '1 second'], answer: 1, explanation: 'Doubling n multiplies n² by 4.' },
  { id: 'bsearch-update', stage: 3, skill: 'binary search boundaries', question: 'Binary search over a sorted array with lo = 0, hi = n − 1 and the loop `while (lo <= hi)`. When a[mid] < target, what is the correct update?', options: ['lo = mid', 'lo = mid + 1', 'hi = mid − 1', 'hi = mid'], answer: 1, explanation: 'a[mid] is already known to be too small, so the next range starts after it. lo = mid could repeat the same mid forever.' },
  { id: 'bsearch-loop', stage: 3, skill: 'binary search boundaries', question: 'What is wrong with this loop?', code: 'while (lo < hi) {\n  const mid = (lo + hi) >> 1;\n  if (a[mid] < t) lo = mid;\n  else hi = mid;\n}', options: ['Nothing, it is correct', 'It can loop forever when hi = lo + 1', 'It skips the last element', 'mid overflows'], answer: 1, explanation: 'With hi = lo + 1, mid equals lo, so lo = mid changes nothing and the range never shrinks. The usual fix is lo = mid + 1.' },
  { id: 'recursion-sum', stage: 3, skill: 'recursion', question: 'What does f(4) return?', code: 'function f(n) {\n  if (n === 0) return 0;\n  return n + f(n - 1);\n}', options: ['4', '10', '24', '0'], answer: 1, explanation: '4 + 3 + 2 + 1 + 0 = 10.' },
  { id: 'recursion-base', stage: 3, skill: 'recursion', question: 'What happens when you call g(3)?', code: 'function g(n) {\n  return n * g(n - 1);\n}', options: ['Returns 6', 'Returns 0', 'Stack overflow (RangeError)', 'Returns undefined'], answer: 2, explanation: 'There is no base case, so the calls never stop until the call stack is exhausted.' },
  { id: 'dp-stairs', stage: 4, skill: 'dynamic programming', question: 'ways(1) = 1, ways(2) = 2, and ways(n) = ways(n − 1) + ways(n − 2). What is ways(5)?', options: ['5', '7', '8', '13'], answer: 2, explanation: 'ways(3) = 3, ways(4) = 5, ways(5) = 8.' },
];

export const QUESTION_VIEWS = QUESTIONS.map(({ answer: _a, explanation: _e, ...q }) => q);

export interface DiagnosticResult {
  correct: number; total: number;
  perQuestion: { id: string; skill: Skill; stage: number; chosen: number; correct: boolean; answer: number; explanation: string }[];
  perStage: { stage: number; correct: number; total: number }[];
  startStage: number; advice: string;
}

export function gradeDiagnostic(answers: Record<string, number>): DiagnosticResult {
  const perQuestion = QUESTIONS.map((q) => ({ id: q.id, skill: q.skill, stage: q.stage, chosen: answers[q.id] ?? -1, correct: answers[q.id] === q.answer, answer: q.answer, explanation: q.explanation }));
  const perStage = [1, 2, 3, 4].map((stage) => { const qs = perQuestion.filter((q) => q.stage === stage); return { stage, correct: qs.filter((q) => q.correct).length, total: qs.length }; });
  // start at the first stage where the learner answered fewer than two thirds correctly
  const startStage = perStage.find((s) => s.correct / s.total < 0.67)?.stage ?? 4;
  const names = ['programming foundations', 'data structures', 'algorithmic patterns', 'advanced problem solving'];
  const advice = startStage === 1 ? 'Start with programming foundations: tracing code, loops, arrays and edge cases. Use easy Arrays and Hashing problems with the Coach at level 0–1.'
    : `You looked solid up to stage ${startStage - 1}. Start with ${names[startStage - 1]}${startStage === 4 ? ': try Dynamic Programming from the easy end.' : '.'} ${startStage === 2 ? 'The Data Structures lab is a good first stop.' : startStage === 3 ? 'The Complexity Lab and the Binary Search problems fit here.' : ''}`.trim();
  return { correct: perQuestion.filter((q) => q.correct).length, total: perQuestion.length, perQuestion, perStage, startStage, advice };
}
