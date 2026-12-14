// Hand-written Python solutions used to prove the Python harness against the same suites the TypeScript references pass.
// They intentionally cover every adapter, comparator and spec kind (list/tree/graph/random pointers, in-place, custom checkers, design, codec).
export const PY_SOLUTIONS: Record<number, string> = {
  1: `def twoSum(nums, target):
    seen = {}
    for i, x in enumerate(nums):
        if target - x in seen:
            return (seen[target - x], i)
        seen[x] = i
    return []
`,
  2: `def addTwoNumbers(l1, l2):
    dummy = tail = ListNode()
    carry = 0
    while l1 or l2 or carry:
        carry, d = divmod(carry + (l1.val if l1 else 0) + (l2.val if l2 else 0), 10)
        tail.next = ListNode(d)
        tail = tail.next
        l1 = l1.next if l1 else None
        l2 = l2.next if l2 else None
    return dummy.next
`,
  4: `def findMedianSortedArrays(nums1, nums2):
    a = sorted(nums1 + nums2)
    n = len(a)
    return a[n // 2] if n % 2 else (a[n // 2 - 1] + a[n // 2]) / 2
`,
  5: `def longestPalindrome(s):
    best = ''
    for c in range(2 * len(s) - 1):
        l, r = c // 2, c // 2 + c % 2
        while l >= 0 and r < len(s) and s[l] == s[r]:
            l, r = l - 1, r + 1
        if r - l - 1 > len(best):
            best = s[l + 1:r]
    return best
`,
  15: `def threeSum(nums):
    nums = sorted(nums)
    out = []
    for i, a in enumerate(nums):
        if i and a == nums[i - 1]:
            continue
        l, r = i + 1, len(nums) - 1
        while l < r:
            s = a + nums[l] + nums[r]
            if s < 0:
                l += 1
            elif s > 0:
                r -= 1
            else:
                out.append([a, nums[l], nums[r]])
                l += 1
                while l < r and nums[l] == nums[l - 1]:
                    l += 1
    return out
`,
  23: `import heapq

def mergeKLists(lists):
    heap = [(n.val, i, n) for i, n in enumerate(lists) if n]
    heapq.heapify(heap)
    dummy = tail = ListNode()
    while heap:
        _, i, n = heapq.heappop(heap)
        tail.next = n
        tail = n
        if n.next:
            heapq.heappush(heap, (n.next.val, i, n.next))
    return dummy.next
`,
  26: `def removeDuplicates(nums):
    k = 0
    for x in nums:
        if k == 0 or x != nums[k - 1]:
            nums[k] = x
            k += 1
    return k
`,
  27: `def removeElement(nums, val):
    k = 0
    for x in nums:
        if x != val:
            nums[k] = x
            k += 1
    return k
`,
  46: `from itertools import permutations

def permute(nums):
    return [list(p) for p in permutations(nums)]
`,
  49: `from collections import defaultdict

def groupAnagrams(strs):
    groups = defaultdict(list)
    for s in strs:
        groups[''.join(sorted(s))].append(s)
    return list(groups.values())
`,
  98: `def isValidBST(root):
    def ok(n, lo, hi):
        return n is None or (lo < n.val < hi and ok(n.left, lo, n.val) and ok(n.right, n.val, hi))
    return ok(root, float('-inf'), float('inf'))
`,
  105: `def buildTree(preorder, inorder):
    pos = {v: i for i, v in enumerate(inorder)}
    it = iter(preorder)
    def build(lo, hi):
        if lo > hi:
            return None
        node = TreeNode(next(it))
        m = pos[node.val]
        node.left = build(lo, m - 1)
        node.right = build(m + 1, hi)
        return node
    return build(0, len(inorder) - 1)
`,
  108: `def sortedArrayToBST(nums):
    def build(lo, hi):
        if lo > hi:
            return None
        m = (lo + hi) // 2
        return TreeNode(nums[m], build(lo, m - 1), build(m + 1, hi))
    return build(0, len(nums) - 1)
`,
  133: `def cloneGraph(node):
    if node is None:
        return None
    copies = {node: Node(node.val)}
    stack = [node]
    while stack:
        cur = stack.pop()
        for nb in cur.neighbors:
            if nb not in copies:
                copies[nb] = Node(nb.val)
                stack.append(nb)
            copies[cur].neighbors.append(copies[nb])
    return copies[node]
`,
  138: `def copyRandomList(head):
    copies = {None: None}
    n = head
    while n:
        copies[n] = Node(n.val)
        n = n.next
    n = head
    while n:
        copies[n].next = copies[n.next]
        copies[n].random = copies[n.random]
        n = n.next
    return copies[head]
`,
  141: `def hasCycle(head):
    slow = fast = head
    while fast and fast.next:
        slow, fast = slow.next, fast.next.next
        if slow is fast:
            return True
    return False
`,
  143: `def reorderList(head):
    if not head or not head.next:
        return
    slow, fast = head, head
    while fast.next and fast.next.next:
        slow, fast = slow.next, fast.next.next
    prev, cur = None, slow.next
    slow.next = None
    while cur:
        cur.next, prev, cur = prev, cur, cur.next
    a, b = head, prev
    while b:
        a.next, b.next, a, b = b, a.next, a.next, b.next
`,
  146: `from collections import OrderedDict

class LRUCache:
    def __init__(self, capacity):
        self.cap = capacity
        self.d = OrderedDict()

    def get(self, key):
        if key not in self.d:
            return -1
        self.d.move_to_end(key)
        return self.d[key]

    def put(self, key, value):
        self.d[key] = value
        self.d.move_to_end(key)
        if len(self.d) > self.cap:
            self.d.popitem(last=False)
`,
  155: `class MinStack:
    def __init__(self):
        self.s = []

    def push(self, val):
        self.s.append((val, min(val, self.s[-1][1]) if self.s else val))

    def pop(self):
        self.s.pop()

    def top(self):
        return self.s[-1][0]

    def getMin(self):
        return self.s[-1][1]
`,
  173: `class BSTIterator:
    def __init__(self, root):
        self.st = []
        self._left(root)

    def _left(self, n):
        while n:
            self.st.append(n)
            n = n.left

    def next(self):
        n = self.st.pop()
        self._left(n.right)
        return n.val

    def hasNext(self):
        return bool(self.st)
`,
  189: `def rotate(nums, k):
    if nums:
        k %= len(nums)
        nums[:] = nums[len(nums) - k:] + nums[:len(nums) - k]
`,
  206: `def reverseList(head):
    prev = None
    while head:
        head.next, prev, head = prev, head, head.next
    return prev
`,
  208: `class Trie:
    def __init__(self):
        self.root = {}

    def insert(self, word):
        n = self.root
        for c in word:
            n = n.setdefault(c, {})
        n['$'] = True

    def _find(self, s):
        n = self.root
        for c in s:
            if c not in n:
                return None
            n = n[c]
        return n

    def search(self, word):
        n = self._find(word)
        return bool(n and '$' in n)

    def startsWith(self, prefix):
        return self._find(prefix) is not None
`,
  210: `from collections import deque

def findOrder(numCourses, prerequisites):
    indeg = [0] * numCourses
    adj = [[] for _ in range(numCourses)]
    for a, b in prerequisites:
        adj[b].append(a)
        indeg[a] += 1
    q = deque(i for i in range(numCourses) if indeg[i] == 0)
    order = []
    while q:
        n = q.popleft()
        order.append(n)
        for m in adj[n]:
            indeg[m] -= 1
            if indeg[m] == 0:
                q.append(m)
    return order if len(order) == numCourses else []
`,
  226: `def invertTree(root):
    if root:
        root.left, root.right = invertTree(root.right), invertTree(root.left)
    return root
`,
  235: `def lowestCommonAncestor(root, p, q):
    while root:
        if p.val < root.val and q.val < root.val:
            root = root.left
        elif p.val > root.val and q.val > root.val:
            root = root.right
        else:
            return root
`,
  269: `from collections import deque

def alienOrder(words):
    adj = {c: set() for w in words for c in w}
    for a, b in zip(words, words[1:]):
        if len(a) > len(b) and a.startswith(b):
            return ''
        for x, y in zip(a, b):
            if x != y:
                adj[x].add(y)
                break
    indeg = {c: 0 for c in adj}
    for c in adj:
        for d in adj[c]:
            indeg[d] += 1
    q = deque(c for c in adj if indeg[c] == 0)
    out = []
    while q:
        c = q.popleft()
        out.append(c)
        for d in adj[c]:
            indeg[d] -= 1
            if indeg[d] == 0:
                q.append(d)
    return ''.join(out) if len(out) == len(adj) else ''
`,
  278: `def firstBadVersion(n, isBadVersion):
    lo, hi = 1, n
    while lo < hi:
        mid = (lo + hi) // 2
        if isBadVersion(mid):
            hi = mid
        else:
            lo = mid + 1
    return lo
`,
  297: `def serialize(root):
    out = []
    def go(n):
        if n is None:
            out.append('#')
            return
        out.append(str(n.val))
        go(n.left)
        go(n.right)
    go(root)
    return ','.join(out)

def deserialize(data):
    it = iter(data.split(','))
    def go():
        t = next(it)
        if t == '#':
            return None
        return TreeNode(int(t), go(), go())
    return go()
`,
  450: `def deleteNode(root, key):
    if root is None:
        return None
    if key < root.val:
        root.left = deleteNode(root.left, key)
    elif key > root.val:
        root.right = deleteNode(root.right, key)
    else:
        if root.left is None:
            return root.right
        if root.right is None:
            return root.left
        nxt = root.right
        while nxt.left:
            nxt = nxt.left
        root.val = nxt.val
        root.right = deleteNode(root.right, nxt.val)
    return root
`,
};
