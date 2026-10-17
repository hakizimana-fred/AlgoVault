import type { CatalogProblem, Difficulty, Topic } from '../shared/types.ts';

// id, title, difficulty (E/M/H), patterns. Optional 5th: explicit slug when it is not derivable from the title.
// Metadata was authored from memory and is flagged 'unverified' until checked against an authorized index
// (see scripts/verify-catalog.ts). Problems marked P are LeetCode Premium problems.
type Row = [id: number, title: string, d: 'E' | 'M' | 'H', patterns: string, extra?: { slug?: string; premium?: true }];

const TABLE: Record<Topic, Row[]> = {
  'Arrays and Hashing': [
    [1, 'Two Sum', 'E', 'hash map'], [217, 'Contains Duplicate', 'E', 'hash set'], [242, 'Valid Anagram', 'E', 'counting'],
    [49, 'Group Anagrams', 'M', 'hash map,sorting'], [347, 'Top K Frequent Elements', 'M', 'bucket sort,heap'],
    [238, 'Product of Array Except Self', 'M', 'prefix/suffix'], [36, 'Valid Sudoku', 'M', 'hash set'],
    [128, 'Longest Consecutive Sequence', 'M', 'hash set'], [14, 'Longest Common Prefix', 'E', 'string scan'],
    [169, 'Majority Element', 'E', 'boyer-moore voting'], [121, 'Best Time to Buy and Sell Stock', 'E', 'running min'],
    [53, 'Maximum Subarray', 'M', "kadane's algorithm"], [152, 'Maximum Product Subarray', 'M', 'running min/max'],
    [560, 'Subarray Sum Equals K', 'M', 'prefix sum,hash map'], [88, 'Merge Sorted Array', 'E', 'two pointers (backwards)'],
    [189, 'Rotate Array', 'M', 'reversal'], [283, 'Move Zeroes', 'E', 'two pointers'],
    [26, 'Remove Duplicates from Sorted Array', 'E', 'two pointers'], [27, 'Remove Element', 'E', 'two pointers'],
    [380, 'Insert Delete GetRandom O(1)', 'M', 'hash map,array,design', { slug: 'insert-delete-getrandom-o1' }],
  ],
  'Two Pointers': [
    [125, 'Valid Palindrome', 'E', 'opposite pointers'], [167, 'Two Sum II - Input Array Is Sorted', 'M', 'opposite pointers', { slug: 'two-sum-ii-input-array-is-sorted' }],
    [15, '3Sum', 'M', 'sort,two pointers'], [11, 'Container With Most Water', 'M', 'opposite pointers,greedy'],
    [42, 'Trapping Rain Water', 'H', 'two pointers,prefix max'], [344, 'Reverse String', 'E', 'opposite pointers'],
    [977, 'Squares of a Sorted Array', 'E', 'two pointers'], [18, '4Sum', 'M', 'sort,two pointers'],
    [16, '3Sum Closest', 'M', 'sort,two pointers'], [75, 'Sort Colors', 'M', 'dutch national flag'],
    [151, 'Reverse Words in a String', 'M', 'string,two pointers'], [392, 'Is Subsequence', 'E', 'two pointers'],
  ],
  'Sliding Window': [
    [3, 'Longest Substring Without Repeating Characters', 'M', 'variable window,hash map'],
    [424, 'Longest Repeating Character Replacement', 'M', 'variable window'], [567, 'Permutation in String', 'M', 'fixed window,counting'],
    [76, 'Minimum Window Substring', 'H', 'variable window,counting'], [239, 'Sliding Window Maximum', 'H', 'monotonic deque'],
    [438, 'Find All Anagrams in a String', 'M', 'fixed window,counting'], [209, 'Minimum Size Subarray Sum', 'M', 'variable window'],
    [643, 'Maximum Average Subarray I', 'E', 'fixed window'], [1456, 'Maximum Number of Vowels in a Substring of Given Length', 'M', 'fixed window'],
    [1004, 'Max Consecutive Ones III', 'M', 'variable window'], [713, 'Subarray Product Less Than K', 'M', 'variable window'],
    [904, 'Fruit Into Baskets', 'M', 'variable window,hash map'],
  ],
  'Stacks and Queues': [
    [20, 'Valid Parentheses', 'E', 'stack'], [155, 'Min Stack', 'M', 'stack,design'], [150, 'Evaluate Reverse Polish Notation', 'M', 'stack'],
    [739, 'Daily Temperatures', 'M', 'monotonic stack'], [853, 'Car Fleet', 'M', 'sorting,stack'], [84, 'Largest Rectangle in Histogram', 'H', 'monotonic stack'],
    [232, 'Implement Queue using Stacks', 'E', 'stack,design'], [225, 'Implement Stack using Queues', 'E', 'queue,design'],
    [496, 'Next Greater Element I', 'E', 'monotonic stack'], [901, 'Online Stock Span', 'M', 'monotonic stack,design'],
    [71, 'Simplify Path', 'M', 'stack'], [394, 'Decode String', 'M', 'stack'],
  ],
  'Binary Search': [
    [704, 'Binary Search', 'E', 'binary search'], [74, 'Search a 2D Matrix', 'M', 'binary search'], [875, 'Koko Eating Bananas', 'M', 'binary search on answer'],
    [153, 'Find Minimum in Rotated Sorted Array', 'M', 'binary search'], [33, 'Search in Rotated Sorted Array', 'M', 'binary search'],
    [981, 'Time Based Key-Value Store', 'M', 'binary search,design'], [4, 'Median of Two Sorted Arrays', 'H', 'binary search on partition'],
    [35, 'Search Insert Position', 'E', 'binary search'], [278, 'First Bad Version', 'E', 'binary search'],
    [34, 'Find First and Last Position of Element in Sorted Array', 'M', 'binary search (bounds)'], [69, 'Sqrt(x)', 'E', 'binary search', { slug: 'sqrtx' }],
    [540, 'Single Element in a Sorted Array', 'M', 'binary search'],
  ],
  'Linked Lists': [
    [206, 'Reverse Linked List', 'E', 'pointer reversal'], [21, 'Merge Two Sorted Lists', 'E', 'dummy head'], [141, 'Linked List Cycle', 'E', 'fast/slow pointers'],
    [143, 'Reorder List', 'M', 'fast/slow,reversal'], [19, 'Remove Nth Node From End of List', 'M', 'two pointers'],
    [138, 'Copy List with Random Pointer', 'M', 'hash map'], [2, 'Add Two Numbers', 'M', 'carry'],
    [287, 'Find the Duplicate Number', 'M', "floyd's cycle detection"], [146, 'LRU Cache', 'M', 'hash map,doubly linked list,design'],
    [23, 'Merge k Sorted Lists', 'H', 'heap,divide and conquer'], [25, 'Reverse Nodes in k-Group', 'H', 'pointer reversal'], [61, 'Rotate List', 'M', 'ring,two pointers'],
  ],
  'Trees and Binary Search Trees': [
    [226, 'Invert Binary Tree', 'E', 'dfs'], [104, 'Maximum Depth of Binary Tree', 'E', 'dfs'], [100, 'Same Tree', 'E', 'dfs'],
    [572, 'Subtree of Another Tree', 'E', 'dfs'], [110, 'Balanced Binary Tree', 'E', 'dfs (height)'], [543, 'Diameter of Binary Tree', 'E', 'dfs (height)'],
    [102, 'Binary Tree Level Order Traversal', 'M', 'bfs'], [199, 'Binary Tree Right Side View', 'M', 'bfs'], [1448, 'Count Good Nodes in Binary Tree', 'M', 'dfs'],
    [98, 'Validate Binary Search Tree', 'M', 'dfs (bounds)'], [230, 'Kth Smallest Element in a BST', 'M', 'inorder'],
    [235, 'Lowest Common Ancestor of a Binary Search Tree', 'M', 'bst property'], [236, 'Lowest Common Ancestor of a Binary Tree', 'M', 'dfs'],
    [105, 'Construct Binary Tree from Preorder and Inorder Traversal', 'M', 'divide and conquer'], [124, 'Binary Tree Maximum Path Sum', 'H', 'dfs (post-order)'],
    [297, 'Serialize and Deserialize Binary Tree', 'H', 'bfs/dfs,design'], [101, 'Symmetric Tree', 'E', 'dfs'], [112, 'Path Sum', 'E', 'dfs'],
    [103, 'Binary Tree Zigzag Level Order Traversal', 'M', 'bfs'], [108, 'Convert Sorted Array to Binary Search Tree', 'E', 'divide and conquer'],
    [173, 'Binary Search Tree Iterator', 'M', 'stack,design'], [450, 'Delete Node in a BST', 'M', 'bst'], [114, 'Flatten Binary Tree to Linked List', 'M', 'dfs'],
    [222, 'Count Complete Tree Nodes', 'E', 'binary search,tree'],
  ],
  'Heaps and Priority Queues': [
    [215, 'Kth Largest Element in an Array', 'M', 'heap,quickselect'], [1046, 'Last Stone Weight', 'E', 'max heap'], [703, 'Kth Largest Element in a Stream', 'E', 'min heap,design'],
    [973, 'K Closest Points to Origin', 'M', 'heap'], [621, 'Task Scheduler', 'M', 'greedy,heap'], [295, 'Find Median from Data Stream', 'H', 'two heaps,design'],
    [355, 'Design Twitter', 'M', 'heap,design'], [632, 'Smallest Range Covering Elements from K Lists', 'H', 'heap'],
  ],
  Backtracking: [
    [78, 'Subsets', 'M', 'backtracking'], [39, 'Combination Sum', 'M', 'backtracking'], [46, 'Permutations', 'M', 'backtracking'], [90, 'Subsets II', 'M', 'backtracking,dedupe'],
    [40, 'Combination Sum II', 'M', 'backtracking,dedupe'], [79, 'Word Search', 'M', 'backtracking,grid'], [131, 'Palindrome Partitioning', 'M', 'backtracking'],
    [17, 'Letter Combinations of a Phone Number', 'M', 'backtracking'], [51, 'N-Queens', 'H', 'backtracking'], [22, 'Generate Parentheses', 'M', 'backtracking'],
    [77, 'Combinations', 'M', 'backtracking'], [37, 'Sudoku Solver', 'H', 'backtracking'],
  ],
  Tries: [
    [208, 'Implement Trie (Prefix Tree)', 'M', 'trie,design', { slug: 'implement-trie-prefix-tree' }],
    [211, 'Design Add and Search Words Data Structure', 'M', 'trie,dfs,design'], [212, 'Word Search II', 'H', 'trie,backtracking'], [648, 'Replace Words', 'M', 'trie'],
  ],
  Graphs: [
    [200, 'Number of Islands', 'M', 'grid dfs/bfs'], [133, 'Clone Graph', 'M', 'dfs/bfs,hash map'], [695, 'Max Area of Island', 'M', 'grid dfs'],
    [417, 'Pacific Atlantic Water Flow', 'M', 'multi-source dfs'], [130, 'Surrounded Regions', 'M', 'grid dfs'], [994, 'Rotting Oranges', 'M', 'multi-source bfs'],
    [207, 'Course Schedule', 'M', 'topological sort'], [210, 'Course Schedule II', 'M', 'topological sort'], [261, 'Graph Valid Tree', 'M', 'union find', { premium: true }],
    [323, 'Number of Connected Components in an Undirected Graph', 'M', 'union find', { premium: true }], [684, 'Redundant Connection', 'M', 'union find'],
    [127, 'Word Ladder', 'H', 'bfs'], [743, 'Network Delay Time', 'M', "dijkstra's algorithm"], [787, 'Cheapest Flights Within K Stops', 'M', 'bellman-ford,bfs'],
    [1584, 'Min Cost to Connect All Points', 'M', 'mst (prim/kruskal)'], [269, 'Alien Dictionary', 'H', 'topological sort', { premium: true }],
    [399, 'Evaluate Division', 'M', 'weighted graph,union find'], [1091, 'Shortest Path in Binary Matrix', 'M', 'grid bfs'],
  ],
  'Intervals and Greedy Algorithms': [
    [56, 'Merge Intervals', 'M', 'sorting,intervals'], [57, 'Insert Interval', 'M', 'intervals'], [435, 'Non-overlapping Intervals', 'M', 'greedy,intervals'],
    [252, 'Meeting Rooms', 'E', 'sorting,intervals', { premium: true }], [253, 'Meeting Rooms II', 'M', 'sweep line,heap', { premium: true }], [55, 'Jump Game', 'M', 'greedy'],
    [45, 'Jump Game II', 'M', 'greedy'], [134, 'Gas Station', 'M', 'greedy'], [846, 'Hand of Straights', 'M', 'greedy,counting'], [763, 'Partition Labels', 'M', 'greedy'],
    [406, 'Queue Reconstruction by Height', 'M', 'greedy,sorting'], [452, 'Minimum Number of Arrows to Burst Balloons', 'M', 'greedy,intervals'],
  ],
  'Dynamic Programming': [
    [70, 'Climbing Stairs', 'E', '1d dp'], [746, 'Min Cost Climbing Stairs', 'E', '1d dp'], [198, 'House Robber', 'M', '1d dp'], [213, 'House Robber II', 'M', '1d dp'],
    [5, 'Longest Palindromic Substring', 'M', 'expand around center'], [647, 'Palindromic Substrings', 'M', 'expand around center'], [91, 'Decode Ways', 'M', '1d dp'],
    [322, 'Coin Change', 'M', 'unbounded knapsack'], [518, 'Coin Change II', 'M', 'unbounded knapsack'], [300, 'Longest Increasing Subsequence', 'M', 'dp,binary search'],
    [1143, 'Longest Common Subsequence', 'M', '2d dp'], [139, 'Word Break', 'M', '1d dp'], [62, 'Unique Paths', 'M', 'grid dp'], [63, 'Unique Paths II', 'M', 'grid dp'],
    [416, 'Partition Equal Subset Sum', 'M', '0/1 knapsack'], [494, 'Target Sum', 'M', '0/1 knapsack'], [72, 'Edit Distance', 'M', '2d dp'], [115, 'Distinct Subsequences', 'H', '2d dp'],
    [10, 'Regular Expression Matching', 'H', '2d dp'], [97, 'Interleaving String', 'M', '2d dp'], [309, 'Best Time to Buy and Sell Stock with Cooldown', 'M', 'state machine dp'],
    [188, 'Best Time to Buy and Sell Stock IV', 'H', 'state machine dp'], [221, 'Maximal Square', 'M', '2d dp'], [516, 'Longest Palindromic Subsequence', 'M', '2d dp'],
  ],
  'Bit Manipulation and Math': [
    [136, 'Single Number', 'E', 'xor'], [191, 'Number of 1 Bits', 'E', 'bit tricks'], [338, 'Counting Bits', 'E', 'dp,bit tricks'], [190, 'Reverse Bits', 'E', 'bit tricks'],
    [268, 'Missing Number', 'E', 'xor,math'], [371, 'Sum of Two Integers', 'M', 'bit tricks'], [7, 'Reverse Integer', 'M', 'math'], [202, 'Happy Number', 'E', 'cycle detection,math'],
  ],
  'Advanced Mixed Problems': [
    [224, 'Basic Calculator', 'H', 'stack'], [32, 'Longest Valid Parentheses', 'H', 'stack,dp'], [980, 'Unique Paths III', 'H', 'backtracking,grid'],
    [968, 'Binary Tree Cameras', 'H', 'tree dp,greedy'], [460, 'LFU Cache', 'H', 'design,hash map'], [41, 'First Missing Positive', 'H', 'in-place hashing'],
    [218, 'The Skyline Problem', 'H', 'sweep line,heap'], [329, 'Longest Increasing Path in a Matrix', 'H', 'dfs+memo'], [410, 'Split Array Largest Sum', 'H', 'binary search on answer'],
    [140, 'Word Break II', 'H', 'backtracking+memo'],
  ],
};

const DIFF: Record<'E' | 'M' | 'H', Difficulty> = { E: 'Easy', M: 'Medium', H: 'Hard' };

export function slugify(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export const CATALOG: CatalogProblem[] = (Object.entries(TABLE) as [Topic, Row[]][]).flatMap(([topic, rows]) =>
  rows.map(([id, title, d, patterns, extra]) => {
    const slug = extra?.slug ?? slugify(title);
    return {
      id, title, slug, url: `https://leetcode.com/problems/${slug}/`, difficulty: DIFF[d], topic,
      patterns: patterns.split(','), metadata: 'unverified' as const, ...(extra?.premium ? { premium: true as const } : {}),
    };
  }),
);

export function catalogById(id: number): CatalogProblem | undefined {
  return CATALOG.find((p) => p.id === id);
}
