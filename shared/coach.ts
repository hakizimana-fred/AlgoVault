// Problem Decomposition Coach: locally authored teaching content.
//
// Provenance matters here, so every piece of guidance carries a source:
//   'authored'  - written specifically for this problem and checked against its reference solution
//   'template'  - a general pattern guide; it is NOT specific to the problem and says so in the UI
// When neither exists for a step the coach says so instead of inventing an explanation.

export const ASSIST_LEVELS = [
  { level: 0, name: 'Independent', blurb: 'Only the questions. You answer in your own words.' },
  { level: 1, name: 'Nudge', blurb: 'A small conceptual push. No algorithm named.' },
  { level: 2, name: 'Specific hint', blurb: 'Names the technique and what to look at.' },
  { level: 3, name: 'Guided reasoning', blurb: 'Walks through why the approach works, step by step.' },
] as const;

export interface DecompositionStep { id: string; title: string; question: string }

export const STEPS: DecompositionStep[] = [
  { id: 'input', title: '1. Input', question: 'What exactly do you receive? Types, sizes, can it be empty, can values repeat or be negative?' },
  { id: 'output', title: '2. Output', question: 'What exactly must you return? A value, an index, a boolean, a list — and what if there is no answer?' },
  { id: 'constraints', title: '3. Constraints', question: 'What do the limits imply? If n can reach 10⁵, which running times are too slow?' },
  { id: 'example', title: '4. Small example', question: 'Solve one tiny example by hand. Write each step you take, as if explaining it to someone.' },
  { id: 'brute', title: '5. Straightforward approach', question: 'What is the simplest correct approach, even if slow? Describe it in plain words.' },
  { id: 'waste', title: '6. Inefficiency', question: 'Where does the simple approach repeat work or look at things it already knew? What is its time and space cost?' },
  { id: 'alternatives', title: '7. Alternatives', question: 'What could remove that waste? Name at least one other approach (sorting? remembering? two ends? a different order?).' },
  { id: 'select', title: '8. Choose', question: 'Which approach do you pick and why? What does it cost in time and space compared with the others?' },
  { id: 'implement', title: '9. Implement', question: 'Write the code. Before running it, name two inputs that could break it.' },
  { id: 'complexity', title: '10. Complexity', question: 'State the time and space complexity of what you wrote, and justify each in one sentence.' },
];

/** What a template/problem guide offers for each assistance level, for each step. All optional. */
export interface StepHelp { nudge?: string; hint?: string; guided?: string }

export interface PatternTemplate {
  id: string;
  name: string;
  /** catalog `patterns` strings that map to this template */
  matches: string[];
  /** how to recognize the pattern in an unfamiliar problem */
  recognize: string[];
  whenUseful: string;
  whyItWorks: string;
  pitfalls: string[];
  complexity: string;
  steps: Partial<Record<string, StepHelp>>;
}

export const TEMPLATES: PatternTemplate[] = [
  {
    id: 'hashing', name: 'Hashing (maps and sets)', matches: ['hash map', 'hash set', 'counting', 'in-place hashing', 'bucket sort'],
    recognize: ['“Have I seen this before?” / “how many of each?”', 'The brute force repeatedly searches the same data for a value.', 'You need to pair, group or de-duplicate things.'],
    whenUseful: 'When a question about earlier data can be answered by key lookup instead of a scan.',
    whyItWorks: 'A hash map/set answers “is key k present, and what is stored with it?” in O(1) on average. Trading O(n) extra memory for O(1) lookups often removes an entire loop.',
    pitfalls: ['Writing the current element into the map before you query it.', 'Using an object as a map with keys like "__proto__"; prefer Map.', 'Forgetting that Map keys compare by identity for objects/arrays (use a string key).'],
    complexity: 'Time O(n) average for one pass; space O(n) for the stored keys.',
    steps: {
      waste: { nudge: 'Look at what the inner loop does: is it searching for something specific?', hint: 'If the inner loop is looking for one particular value, could you know in advance which value that is?', guided: 'For each element you can say exactly what partner or key you are looking for. A search for a known key is exactly what a hash map is for.' },
      alternatives: { nudge: 'What could you remember about the elements you have already passed?', hint: 'Store what you have seen in a Map or Set so each query is a lookup instead of a scan.', guided: 'Make one pass. Before using the current element, query the structure for what you need; afterwards store the current element. The order (query, then store) matters.' },
      select: { hint: 'Compare: scan-per-element is O(n²) time, O(1) space; map-per-element is O(n) time, O(n) space.' },
    },
  },
  {
    id: 'two-pointers', name: 'Two pointers', matches: ['two pointers', 'opposite pointers', 'two pointers (backwards)', 'dedupe', 'dutch national flag', 'reversal'],
    recognize: ['Sorted input, or a symmetric structure (palindrome, ends of an array).', 'You compare or combine elements from two positions.', 'In-place rearrangement with O(1) extra space.'],
    whenUseful: 'When two positions can move monotonically toward a goal so that each step discards candidates.',
    whyItWorks: 'If the data is ordered, a comparison at the two ends tells you which end cannot be part of any better answer, so you can move that pointer without missing a solution. Each pointer moves at most n steps.',
    pitfalls: ['Moving the wrong pointer (move the one the comparison proves useless).', 'Loop condition left < right vs left <= right.', 'Not skipping duplicates when the output must be unique.'],
    complexity: 'Time O(n) after sorting (O(n log n) with the sort); space O(1).',
    steps: {
      waste: { nudge: 'Does checking every pair examine pairs that could be ruled out in bulk?', hint: 'If the array were sorted, what could the comparison of the smallest and largest candidate tell you?', guided: 'With sorted data, when the sum is too big only a smaller right element can help, so the current right element can be dropped for good; when too small, drop the left. Each comparison removes one candidate.' },
      alternatives: { nudge: 'Where could you place two markers so that each comparison discards one of them?', hint: 'Put one pointer at each end (or both at the start) and decide by the comparison which pointer moves.', guided: 'State the invariant in words: “all candidates outside [left, right] are ruled out”. Every move must keep it true and shrink the range.' },
    },
  },
  {
    id: 'sliding-window', name: 'Sliding window', matches: ['fixed window', 'variable window'],
    recognize: ['“Longest/shortest/any contiguous subarray or substring such that …”', 'The condition can be updated incrementally when one element enters or leaves.'],
    whenUseful: 'Contiguous ranges whose validity changes in a predictable way when the right end grows or the left end shrinks.',
    whyItWorks: 'Instead of recomputing every range from scratch (O(n²) ranges), keep a running summary of the current window and update it in O(1) as the ends move. Both ends only move forward, so total movement is O(n).',
    pitfalls: ['Shrinking the window with if instead of while.', 'Updating the answer at the wrong moment (before the window is valid again).', 'Forgetting to remove the element leaving the window from the summary.'],
    complexity: 'Time O(n) (each index enters and leaves once); space O(window summary).',
    steps: {
      waste: { nudge: 'Do neighbouring ranges overlap? What do they share?', hint: 'Two consecutive windows share almost all their elements; recomputing the shared part is the waste.', guided: 'Moving the window by one changes only one element on each side, so the summary (sum, counts, distinct set) can be adjusted by adding the new element and subtracting the old.' },
      alternatives: { hint: 'Keep left and right indices and a summary of nums[left..right]; grow right, then shrink left while the window is invalid.', guided: 'Loop right over the array: add nums[right] to the summary; while the window violates the rule, remove nums[left] and advance left; then record the best window.' },
    },
  },
  {
    id: 'binary-search', name: 'Binary search', matches: ['binary search', 'binary search on answer', 'binary search on partition', 'binary search (bounds)'],
    recognize: ['Sorted or rotated-sorted data; “find the first/last position where …”', 'A yes/no predicate that flips exactly once as the answer grows (search on the answer).', 'Required time O(log n).'],
    whenUseful: 'Whenever you can discard half of the remaining candidates with one comparison.',
    whyItWorks: 'If candidates are ordered with respect to a monotone predicate, testing the middle tells you which half contains the boundary; the other half cannot, so the range halves each step.',
    pitfalls: ['Mixing inclusive and half-open ranges (lo <= hi with hi = n).', 'lo = mid without +1 can loop forever.', 'Overflow in other languages: lo + (hi − lo) / 2.', 'Returning the wrong end when the target may be absent.'],
    complexity: 'Time O(log n); space O(1).',
    steps: {
      waste: { nudge: 'What does a single comparison with the middle element tell you about all the others?', hint: 'In sorted data one comparison eliminates half of the elements at once.', guided: 'A linear scan treats every position as independent. Order links them: if a[mid] is too small, every position left of mid is too small too.' },
      alternatives: { hint: 'Decide the invariant first: which interval is guaranteed to contain the answer? Then choose the loop condition and both updates to match it.', guided: 'Inclusive version: lo=0, hi=n−1, while lo<=hi; mid=lo+((hi−lo)>>1); if a[mid]===target return mid; if a[mid]<target lo=mid+1 else hi=mid−1. Every update excludes mid, so the range strictly shrinks.' },
    },
  },
  {
    id: 'stack', name: 'Stack (and monotonic stack)', matches: ['stack', 'monotonic stack', 'monotonic deque', 'queue'],
    recognize: ['Matching pairs/nesting (brackets, tags, parentheses).', '“Most recent unmatched …”, undo, evaluate expressions.', '“Next greater/smaller element”.'],
    whenUseful: 'When the newest unresolved item is always the next one you must deal with (last in, first out).',
    whyItWorks: 'A stack stores the items still waiting for a partner, ordered by recency. A monotonic stack additionally keeps them sorted, so each element is pushed and popped at most once.',
    pitfalls: ['Popping from an empty stack.', 'Forgetting that a non-empty stack at the end means unmatched items.', 'Storing values when you need indices (or vice versa).'],
    complexity: 'Time O(n) (each element pushed and popped once); space O(n).',
    steps: {
      alternatives: { nudge: 'Which unresolved thing do you need to look at next — the oldest or the newest?', hint: 'If the newest unresolved item is always the one to resolve first, use a stack.', guided: 'Scan left to right. Push things that wait for a partner; when an element can resolve the top, pop it. Check the stack at the end.' },
    },
  },
  {
    id: 'linked-list', name: 'Linked-list pointers', matches: ['pointer reversal', 'dummy head', 'fast/slow pointers', 'fast/slow', "floyd's cycle detection", 'doubly linked list', 'carry', 'ring'],
    recognize: ['Rewiring next pointers; merging, reversing, removing nodes.', 'Cycle detection or finding the middle with O(1) space.'],
    whenUseful: 'When the structure can only be walked forward and you must avoid extra memory.',
    whyItWorks: 'Pointer moves are local: save what you are about to overwrite, rewire, then advance. Fast/slow pointers move at different speeds so they meet iff there is a cycle, and the slow pointer is at the middle when the fast one finishes.',
    pitfalls: ['Overwriting next before saving it (losing the rest of the list).', 'Forgetting the head/empty-list cases (a dummy head helps).', 'Leaving the last node pointing into the old list (creates a cycle).'],
    complexity: 'Time O(n); space O(1) for in-place pointer methods.',
    steps: {
      implement: { nudge: 'Before each pointer assignment, ask: what do I lose if I overwrite this?', hint: 'Draw three nodes and their arrows before and after each step; keep prev, curr, next variables.', guided: 'Reversal loop: next = curr.next; curr.next = prev; prev = curr; curr = next. The order is what keeps the rest of the list reachable.' },
    },
  },
  {
    id: 'tree-traversal', name: 'Tree traversal (DFS / BFS)', matches: ['dfs', 'dfs (height)', 'dfs (bounds)', 'dfs (post-order)', 'inorder', 'bst', 'bst property', 'tree', 'tree dp', 'bfs', 'bfs/dfs'],
    recognize: ['The answer for a node depends on the answers of its children (DFS / recursion).', '“Level by level” or shortest number of steps (BFS).', 'A BST: in-order is sorted.'],
    whenUseful: 'Any problem over trees or graphs where you must visit every node or combine child results.',
    whyItWorks: 'A tree is a node plus smaller trees, so recursion mirrors the structure: solve the children, then combine. BFS uses a queue to visit nodes in order of distance from the root.',
    pitfalls: ['Missing the null base case.', 'Confusing pre/in/post-order (which moment you do the work).', 'Recursing on a skewed tree of 10⁵ nodes (stack depth).', 'BST validity needs bounds from all ancestors, not just the parent.'],
    complexity: 'Time O(n) (each node once); space O(h) for DFS, O(width) for BFS.',
    steps: {
      alternatives: { nudge: 'If you knew the answer for the left and right subtrees, how would you get the answer for this node?', hint: 'Define what the function returns for a node, trust it for the children, and write only the combine step plus the null base case.', guided: '1) What does f(node) mean? 2) What is f(null)? 3) How do f(left) and f(right) combine into f(node)? Writing those three lines is the whole solution.' },
    },
  },
  {
    id: 'graph-traversal', name: 'Graph traversal (grid / BFS / DFS)', matches: ['grid dfs', 'grid dfs/bfs', 'dfs/bfs', 'grid bfs', 'multi-source dfs', 'multi-source bfs', 'cycle detection', 'topological sort', 'union find', 'dijkstra\'s algorithm', 'bellman-ford', 'mst (prim/kruskal)', 'weighted graph', 'grid'],
    recognize: ['Cells or nodes connected to neighbours; “islands”, “regions”, “reachable”, “shortest path”.', 'Dependencies between tasks (topological order).'],
    whenUseful: 'When the data is a set of nodes with neighbours (explicit, or implicit in a grid).',
    whyItWorks: 'Visit a node, mark it visited, then explore its unvisited neighbours. The visited set guarantees every node is processed once, so the traversal is O(V + E). BFS finds shortest paths in unweighted graphs because it expands by distance.',
    pitfalls: ['Marking visited when you pop instead of when you push (duplicates in the queue).', 'Grid bounds checks before indexing.', 'Forgetting disconnected components (loop over all start nodes).'],
    complexity: 'Time O(V + E); space O(V).',
    steps: {
      alternatives: { hint: 'Treat each cell/node as a vertex; write the neighbours function first, then a traversal with a visited set.', guided: 'For each unvisited start node: traverse everything reachable, marking visited, and count one component. The traversal is a loop (BFS queue / DFS stack) or recursion.' },
    },
  },
  {
    id: 'backtracking', name: 'Backtracking', matches: ['backtracking', 'backtracking+memo'],
    recognize: ['“Generate all …” subsets, permutations, combinations, placements.', 'Choices made in sequence that may need to be undone.'],
    whenUseful: 'When you must enumerate or search a space of choices and prune the branches that cannot work.',
    whyItWorks: 'Build the answer one choice at a time. If the partial answer is invalid, return immediately (pruning); after exploring a choice, undo it so the next choice starts from the same state.',
    pitfalls: ['Forgetting to undo (push without pop).', 'Pushing the live array instead of a copy into the results.', 'Generating duplicates when the input has repeats (sort and skip equal siblings).'],
    complexity: 'Time is exponential in the worst case (e.g. O(n·2ⁿ) for subsets); space O(depth).',
    steps: {
      alternatives: { hint: 'Define the state (what has been chosen), the choices from here, and when the state is complete.', guided: 'function go(state): if complete → record a copy; for each choice that keeps the state valid: apply it, go(state), undo it.' },
    },
  },
  {
    id: 'greedy', name: 'Greedy and intervals', matches: ['greedy', 'intervals', 'sweep line', 'running min', 'running min/max', 'prefix max', 'kadane\'s algorithm', 'boyer-moore voting'],
    recognize: ['Make the locally best choice and never reconsider it; often after sorting.', 'Intervals: sort by start (or end) and sweep.', 'A single pass with one or two running values.'],
    whenUseful: 'When a local choice provably cannot hurt the global answer (an exchange argument), or when a sweep over sorted data suffices.',
    whyItWorks: 'If choosing the best-looking option now never prevents an optimal answer later, committing to it is safe, which collapses the search to one pass. The proof (not the code) is the hard part.',
    pitfalls: ['Choosing a greedy rule without an argument for why it is safe; test it against brute force.', 'Sorting by the wrong key (start vs end).', 'Treating touching intervals ([1,2],[2,3]) incorrectly.'],
    complexity: 'Time O(n log n) when sorting is needed, else O(n); space O(1)–O(n).',
    steps: {
      select: { hint: 'Before committing to a greedy rule, try to find a small counterexample. If you cannot, say why the local choice is safe.' },
    },
  },
  {
    id: 'dynamic-programming', name: 'Dynamic programming', matches: ['1d dp', '2d dp', 'dp', 'grid dp', 'unbounded knapsack', '0/1 knapsack', 'state machine dp', 'dfs+memo', 'expand around center', 'divide and conquer'],
    recognize: ['“Count the ways”, “minimum/maximum cost”, “is it possible”.', 'A plain recursion would solve the same subproblem many times.', 'The answer for size n depends on answers for smaller sizes.'],
    whenUseful: 'When subproblems overlap and an optimal answer can be built from optimal answers to smaller subproblems.',
    whyItWorks: 'Define the state (what identifies a subproblem), the transition (how a state’s value follows from smaller states) and the base cases. Computing each state once (memoized recursion, or a table in dependency order) turns exponential work into (#states × transition cost).',
    pitfalls: ['A state that omits something the future depends on.', 'Wrong evaluation order in a bottom-up table.', 'Off-by-one in table size (n + 1).', 'Using mutable arguments as memo keys.'],
    complexity: 'Time = number of states × cost per transition; space = number of states (often reducible by keeping only the last row/values).',
    steps: {
      alternatives: { nudge: 'What is the smallest version of this problem, and how would the next size use its answer?', hint: 'Write the recurrence in words first: “the best answer for i is …”. Then identify the base cases.', guided: '1) State: what parameters identify a subproblem? 2) Transition: how does dp[state] depend on smaller states? 3) Base cases. 4) Order: compute dependencies first. 5) Answer: which state is the final one?' },
    },
  },
  {
    id: 'heap', name: 'Heap / priority queue', matches: ['heap', 'max heap', 'min heap', 'two heaps', 'quickselect'],
    recognize: ['“Top k”, “k-th largest”, repeatedly take the smallest/largest.', 'Merging k sorted sources; running median (two heaps).'],
    whenUseful: 'When you repeatedly need the current minimum or maximum of a changing collection.',
    whyItWorks: 'A heap keeps the extreme element at the top and restores order in O(log n) after each insert/remove, so k selections cost O(n log k) instead of sorting everything.',
    pitfalls: ['Using a max-heap where a min-heap of size k is needed (and vice versa).', 'JavaScript has no built-in heap: you must implement one.'],
    complexity: 'Insert/extract O(log n); build O(n); top-k in O(n log k).',
    steps: {},
  },
  {
    id: 'bits-math', name: 'Bit manipulation and math', matches: ['bit tricks', 'xor', 'math', 'string scan', 'string', 'array', 'prefix sum', 'prefix/suffix', 'sorting', 'sort'],
    recognize: ['Pairs cancel (x ^ x = 0); powers of two; parity.', 'Prefix/suffix products or sums replace repeated range computations.'],
    whenUseful: 'When algebraic structure (cancelling, counting, prefix totals) replaces searching.',
    whyItWorks: 'XOR is associative and commutative and x ^ x = 0, so a sequence where everything appears twice except one value XORs to that value. A prefix array turns any range query into a subtraction.',
    pitfalls: ['32-bit behaviour of JavaScript bitwise operators (they convert to int32).', 'Operator precedence: parenthesize bit expressions.'],
    complexity: 'Usually O(n) time and O(1)–O(n) space.',
    steps: {},
  },
  {
    id: 'trie', name: 'Trie', matches: ['trie'],
    recognize: ['Many strings sharing prefixes; autocomplete; prefix queries; word search over a dictionary.'],
    whenUseful: 'When you query by prefix repeatedly.',
    whyItWorks: 'Each node represents a prefix and its children the possible next letters, so a prefix query costs O(length of the prefix) regardless of how many words are stored.',
    pitfalls: ['Confusing “is a prefix” with “is a word” (needs an end marker).'],
    complexity: 'Insert/search O(L) for word length L; space O(total characters).',
    steps: {},
  },
];

export function templatesFor(patterns: string[]): PatternTemplate[] {
  const out: PatternTemplate[] = [];
  for (const t of TEMPLATES) if (patterns.some((p) => t.matches.includes(p.toLowerCase())) && !out.includes(t)) out.push(t);
  return out;
}

/** Problem-specific guidance, authored for these problems and checked against their reference solutions. */
export interface ProblemGuide {
  /** short, authored answers to the ten steps (revealed only after the learner has written their own) */
  reference: Partial<Record<string, string>>;
  steps: Partial<Record<string, StepHelp>>;
}

export const PROBLEM_GUIDES: Record<number, ProblemGuide> = {
  1: {
    reference: {
      input: 'An array of integers nums and an integer target.', output: 'The indices (two different positions) of the two numbers that add up to target.',
      constraints: 'If n can reach 10⁴ or more, checking all pairs (≈ n²/2 operations) gets slow; one O(n) pass is comfortable.',
      example: 'nums = [2,7,11,15], target = 9. Take 2: I need 7. Not seen yet; remember 2 at index 0. Take 7: I need 2. 2 was seen at index 0 → answer [0,1].',
      brute: 'For each i, for each j > i, check nums[i] + nums[j] === target.', waste: 'For each element the inner loop searches for one specific value (target − nums[i]). That is O(n²) time, O(1) space.',
      alternatives: 'Sort and use two pointers (loses the original indices unless you keep them; O(n log n)). Or remember seen values in a hash map: O(n) time, O(n) space.',
      select: 'The hash map: one pass, and each lookup is O(1). It spends O(n) memory to save a whole loop.',
      implement: 'Loop i; need = target − nums[i]; if seen has need return [seen.get(need), i]; otherwise seen.set(nums[i], i). Edge cases: duplicates like [3,3] target 6, and an element that is its own complement.',
      complexity: 'Time O(n): one pass, O(1) per lookup (average). Space O(n): the map holds up to n entries.',
    },
    steps: {
      example: { nudge: 'When you are at one number, is there exactly one other number that would complete the sum?', hint: 'For nums[i] the partner must equal target − nums[i]. What do you know about the numbers before i?' },
      waste: { guided: 'The inner loop of the brute force exists only to find the partner. The partner’s value is known in advance (target − current), so the search for it is what a lookup structure can replace.' },
      implement: { hint: 'Order inside the loop: first look up the complement, then store the current number. Why does this order handle [3,3] with target 6 correctly?', guided: 'At i = 0 the map is empty, so no match; store 3 → 0. At i = 1 the complement 3 is in the map (index 0) → return [0, 1]. If you stored first, i = 0 would match itself.' },
    },
  },
  121: {
    reference: {
      input: 'An array prices; prices[i] is the price on day i.', output: 'The maximum profit from one buy followed by a later sell; 0 if no profit is possible.',
      constraints: 'Typical limits (from memory, unverified): up to ~10⁵ days: O(n²) pairs is too slow; one pass is needed.',
      example: 'prices = [7,1,5,3,6,4]: cheapest so far is 7, then 1; selling at 5 gives 4; at 6 gives 5 (best).',
      brute: 'Try every pair (buy day i, sell day j > i) and keep the best difference.', waste: 'For each sell day we rescan all earlier days only to find the cheapest one — a value that can be maintained as we go. O(n²) time.',
      alternatives: 'Track the minimum price seen so far while scanning (O(n)). Or Kadane on daily differences.', select: 'Running minimum: one pass, O(1) memory.',
      implement: 'minPrice = Infinity, best = 0. For each price: best = max(best, price − minPrice); minPrice = min(minPrice, price). Edge cases: strictly decreasing prices → 0; single day → 0.',
      complexity: 'Time O(n), space O(1).',
    },
    steps: {
      waste: { nudge: 'For each possible sell day, which buy day is always the best choice?', hint: 'For a fixed sell day, the best buy day is the cheapest day before it. Can you keep that value up to date as you scan?' },
    },
  },
  20: {
    reference: {
      input: 'A string made only of ()[]{} characters.', output: 'true if every opening bracket is closed by the same kind in the correct order.',
      constraints: 'Typical limits (from memory, unverified): length up to ~10⁴: a single O(n) pass.',
      example: '"([)]": ( opens, [ opens, ) arrives but the most recent open is [ → mismatch → false.',
      brute: 'Repeatedly delete adjacent "()", "[]", "{}" pairs until nothing changes; valid iff the string becomes empty.', waste: 'Each deletion pass rescans the string: O(n²) in the worst case.',
      alternatives: 'A stack of open brackets; or the repeated-removal idea simulated with a stack.', select: 'The stack: the most recent unmatched opener is always the one a closer must match.',
      implement: 'For each char: if opener push; else if stack empty or top does not match → false; else pop. Return stack.length === 0. Edge cases: odd length, only closers, leftover openers.',
      complexity: 'Time O(n), space O(n).',
    },
    steps: {
      alternatives: { nudge: 'When a closing bracket arrives, which opening bracket must it match?', hint: 'It must match the most recent unmatched opener. What structure gives you “most recent” cheaply?' },
    },
  },
  704: {
    reference: {
      input: 'A sorted (ascending) array of distinct integers and a target.', output: 'The index of target, or −1.',
      constraints: 'Typical limits (from memory, unverified): the array may be large; sorted input and the wish for logarithmic time point to halving.',
      example: '[−1,0,3,5,9,12], target 9: middle 3 < 9 → look right; middle 9 → found at index 4.',
      brute: 'Scan left to right comparing each element.', waste: 'The scan ignores that the array is sorted: O(n).',
      alternatives: 'Binary search on the sorted array.', select: 'Binary search: O(log n) time, O(1) space.',
      implement: 'lo = 0, hi = n − 1; while lo <= hi: mid = lo + ((hi − lo) >> 1); equal → return; smaller → lo = mid + 1; else hi = mid − 1. Return −1. Edge cases: empty array, single element, target outside the range.',
      complexity: 'Time O(log n), space O(1).',
    },
    steps: {
      alternatives: { hint: 'What does comparing target with the middle element tell you about the whole left half or right half?' },
      implement: { hint: 'Write down what lo and hi mean (an inclusive range that may still contain the target) and make the loop condition and both updates keep that meaning.' },
    },
  },
  206: {
    reference: {
      input: 'The head of a singly linked list (possibly null).', output: 'The head of the reversed list.',
      constraints: 'Typical limits (from memory, unverified): up to ~5000 nodes; the point is doing it in place with O(1) extra space.',
      example: '1→2→3: flip each arrow in turn: 1←2 3 ... finally 3→2→1.',
      brute: 'Copy the values into an array and rebuild the list backwards.', waste: 'Uses O(n) extra memory and creates new nodes.',
      alternatives: 'Iterative pointer reversal; recursion (reverse the rest, then fix the link).', select: 'Iterative reversal: O(n) time, O(1) space, no recursion depth.',
      implement: 'prev = null, curr = head; while curr: next = curr.next; curr.next = prev; prev = curr; curr = next. Return prev. Edge cases: empty list, one node.',
      complexity: 'Time O(n), space O(1) iterative (O(n) stack for recursion).',
    },
    steps: {
      implement: { nudge: 'What do you lose when you change curr.next? Where must you save it first?', hint: 'Keep three references: prev, curr, and next (saved before you rewire).' },
    },
  },
  104: {
    reference: {
      input: 'The root of a binary tree (possibly null).', output: 'The number of nodes on the longest path from the root down to a leaf.',
      constraints: 'Typical limits (from memory, unverified): up to ~10⁴ nodes; every node must be visited once.',
      example: '[3,9,20,null,null,15,7]: left subtree depth 1, right subtree depth 2 → answer 3.',
      brute: 'Enumerate every root-to-leaf path and take the longest.', waste: 'Enumerating paths stores or recomputes shared prefixes; the depth of a node only depends on its children.',
      alternatives: 'Recursive DFS (1 + max of children); BFS counting levels.', select: 'Recursive DFS: three lines, O(n) time, O(h) space.',
      implement: 'if (!root) return 0; return 1 + Math.max(depth(root.left), depth(root.right)). Edge cases: empty tree → 0, a skewed tree (deep recursion).',
      complexity: 'Time O(n), space O(h) for the call stack (h = height; O(n) if skewed).',
    },
    steps: {
      alternatives: { nudge: 'If you knew the depth of the left and right subtrees, what would the depth of the whole tree be?' },
    },
  },
  70: {
    reference: {
      input: 'An integer n: the number of stairs.', output: 'The number of distinct ways to climb them taking 1 or 2 steps at a time.',
      constraints: 'Typical limits (from memory, unverified): n is small (≤ 45) but plain recursion would take exponential time.',
      example: 'n = 3: 1+1+1, 1+2, 2+1 → 3 ways. n = 2: 2 ways. n = 1: 1 way.',
      brute: 'Recursion: ways(n) = ways(n−1) + ways(n−2).', waste: 'ways(n−2) is computed again inside ways(n−1): the same subproblems repeat, giving O(2ⁿ).',
      alternatives: 'Memoize the recursion; fill a table bottom-up; keep only the last two values.', select: 'Two variables bottom-up: O(n) time, O(1) space.',
      implement: 'a = 1 (ways to 1), b = 2 (ways to 2); for i = 3..n: [a, b] = [b, a + b]. Handle n ≤ 2 directly.',
      complexity: 'Time O(n), space O(1).',
    },
    steps: {
      alternatives: { nudge: 'To stand on step n, what was your last move — and where were you before it?', hint: 'The last move was a 1-step or a 2-step, so ways(n) is the sum of two smaller answers.' },
      example: { hint: 'Compute n = 1, 2, 3, 4, 5 by hand and look at the sequence of answers.' },
    },
  },
  200: {
    reference: {
      input: 'A grid of "1" (land) and "0" (water) characters.', output: 'The number of islands: groups of land cells connected horizontally or vertically.',
      constraints: 'Typical limits (from memory, unverified): up to ~300×300 cells: each cell may be visited once (O(rows·cols)).',
      example: 'Two separate groups of 1s → 2. Scan the grid; the first unvisited 1 starts an island, and a flood fill marks all of its cells.',
      brute: 'For each land cell, search the grid again for connected cells to decide whether it is new.', waste: 'Rediscovering the same island from each of its cells repeats work.',
      alternatives: 'DFS flood fill; BFS flood fill; union-find over adjacent land cells.', select: 'DFS/BFS flood fill marking visited cells: O(R·C) time.',
      implement: 'For each cell: if "1": count++ and flood(r, c) which sets the cell to visited ("0") and recurses on the 4 neighbours inside bounds. Edge cases: empty grid, all water, all land (deep recursion → prefer an explicit stack).',
      complexity: 'Time O(R·C); space O(R·C) worst case for the stack/queue.',
    },
    steps: {
      alternatives: { nudge: 'Once you find one land cell, how can you be sure you never count that island again?', hint: 'When you discover land, explore and mark every cell connected to it before moving on.' },
    },
  },
  3: {
    reference: {
      input: 'A string s.', output: 'The length of the longest substring (contiguous) with no repeated character.',
      constraints: 'Typical limits (from memory, unverified): length up to ~5·10⁴: O(n²) over all substrings is too slow.',
      example: '"abcabcbb": "abc" is valid (3); extending to the next "a" repeats, so move the left end past the earlier "a" → "bca" is again 3.',
      brute: 'Check every substring for duplicates.', waste: 'Overlapping substrings are re-checked from scratch: O(n²)–O(n³).',
      alternatives: 'Sliding window with a Set (shrink while a duplicate exists); window with a Map of last positions (jump left directly).', select: 'Sliding window with last-seen indices: each index enters once, O(n).',
      implement: 'left = 0; for right: if last.has(s[right]) and last.get(s[right]) >= left → left = last.get(...) + 1; last.set(s[right], right); best = max(best, right − left + 1). Edge cases: empty string, all same characters.',
      complexity: 'Time O(n); space O(min(n, alphabet)).',
    },
    steps: {
      waste: { nudge: 'When you extend a valid substring by one character, how much of the previous check can you reuse?' },
      alternatives: { hint: 'Keep a window [left, right] that is always duplicate-free. What must happen to left when the new character is already inside the window?' },
    },
  },
  56: {
    reference: {
      input: 'A list of intervals [start, end].', output: 'The list of non-overlapping intervals that cover the same ranges.',
      constraints: 'Typical limits (from memory, unverified): up to ~10⁴ intervals: comparing all pairs is O(n²); sorting makes it O(n log n).',
      example: '[[1,3],[2,6],[8,10]]: [1,3] and [2,6] overlap → [1,6]; [8,10] is separate.',
      brute: 'Repeatedly find any two overlapping intervals and merge them until none overlap.', waste: 'Each pass compares many pairs, and merges can enable new overlaps: O(n²) or worse.',
      alternatives: 'Sort by start, then sweep once keeping the current merged interval.', select: 'Sort + sweep: after sorting by start, only the last merged interval can overlap the next one.',
      implement: 'Sort by start. For each interval: if it starts after the last merged end → push a copy; else last.end = max(last.end, end). Edge cases: touching intervals [1,4],[4,5] merge; one interval contains another; unsorted input.',
      complexity: 'Time O(n log n) for the sort; space O(n) for the output.',
    },
    steps: {
      alternatives: { nudge: 'If the intervals were ordered in some way, which neighbours could possibly overlap?', hint: 'Sort by start time; then an interval can only overlap the one merged just before it.' },
    },
  },
};

export interface CoachStepView {
  id: string; title: string; question: string;
  /** assistance text unlocked at the learner's chosen level (never above it) */
  help: { level: 1 | 2 | 3; source: 'authored' | 'template'; templateName?: string; text: string }[];
  /** whether a problem-specific reference answer exists (revealed on request, after the learner wrote their own) */
  hasReference: boolean;
}

/**
 * Assemble the coach for one problem at an assistance level. Nothing above `level` is included, so a client that is
 * at level 0 never even receives the hints.
 */
export function coachFor(problemId: number, patterns: string[], hints: string[], level: number): { steps: CoachStepView[]; templates: { id: string; name: string; recognize: string[]; whenUseful: string; whyItWorks: string; pitfalls: string[]; complexity: string }[]; hasAuthoredGuide: boolean } {
  const guide = PROBLEM_GUIDES[problemId];
  const templates = templatesFor(patterns);
  const steps = STEPS.map((st): CoachStepView => {
    const help: CoachStepView['help'] = [];
    const levels: [1 | 2 | 3, keyof StepHelp][] = [[1, 'nudge'], [2, 'hint'], [3, 'guided']];
    for (const [lv, key] of levels) {
      if (lv > level) continue;
      const own = guide?.steps[st.id]?.[key];
      if (own) { help.push({ level: lv, source: 'authored', text: own }); continue; }
      for (const t of templates) {
        const tx = t.steps[st.id]?.[key];
        if (tx) { help.push({ level: lv, source: 'template', templateName: t.name, text: tx }); break; }
      }
    }
    if (level >= 2 && st.id === 'alternatives') for (const h of hints) help.push({ level: 2, source: 'authored', text: h });
    return { id: st.id, title: st.title, question: st.question, help, hasReference: !!guide?.reference[st.id] };
  });
  return {
    steps,
    templates: level >= 1 ? templates.map(({ id, name, recognize, whenUseful, whyItWorks, pitfalls, complexity }) => ({ id, name, recognize, whenUseful, whyItWorks: level >= 3 ? whyItWorks : '', pitfalls: level >= 2 ? pitfalls : [], complexity: level >= 3 ? complexity : '' })) : [],
    hasAuthoredGuide: !!guide,
  };
}

export function referenceFor(problemId: number, stepId: string): string | null {
  return PROBLEM_GUIDES[problemId]?.reference[stepId] ?? null;
}
