# AlgoVault Python test harness. Runs INSIDE the bubblewrap sandbox (same protocol as harness.cjs).
# Protocol: job JSON arrives on stdin; one result record per line goes to stdout, prefixed with a per-run nonce.
# Each test gets a hard wall-clock timeout through an interval timer that raises a BaseException.
import io
import json
import math
import os
import signal
import sys
import time
import traceback
import typing

MAX_NODES = 200000

job = json.load(sys.stdin)
nonce = job['nonce']
code = job['code']
spec = job['spec']
tests = job['tests']
limits = job['limits']
OUT_CAP = int(limits.get('outputKb') or 64) * 1024
PER_TEST_S = limits['perTestMs'] / 1000.0

_out = os.fdopen(os.dup(1), 'wb', buffering=0)


def emit(rec):
    _out.write((nonce + json.dumps(rec, allow_nan=False) + '\n').encode('utf-8'))


class _Timeout(BaseException):
    """BaseException so `except Exception` in user code cannot swallow the time limit."""


def _on_alarm(_sig, _frame):
    raise _Timeout()


signal.signal(signal.SIGALRM, _on_alarm)


def arm(seconds):
    signal.setitimer(signal.ITIMER_REAL, seconds)


def disarm():
    signal.setitimer(signal.ITIMER_REAL, 0)


# ---------- captured stdout/stderr of the learner's code ----------
class Capture(io.TextIOBase):
    def __init__(self):
        self.parts = []
        self.size = 0
        self.over = False

    def writable(self):
        return True

    def write(self, s):
        if self.over:
            return len(s)
        self.parts.append(s)
        self.size += len(s)
        if self.size > OUT_CAP:
            self.over = True
            self.parts = [''.join(self.parts)[:OUT_CAP], '\n[output truncated]']
        return len(s)

    def text(self):
        return ''.join(self.parts)

    def reset(self):
        self.parts = []
        self.size = 0
        self.over = False


cap = Capture()
sys.stdout = cap
sys.stderr = cap


# ---------- JSON-safe cloning ----------
def to_safe(v, budget=None, depth=0):
    if budget is None:
        budget = [MAX_NODES]
    budget[0] -= 1
    if budget[0] < 0:
        raise ValueError('Value too large to display')
    if depth > 200:
        raise ValueError('Value nested too deeply (cycle?)')
    if v is None or isinstance(v, (bool, str)):
        return v
    if isinstance(v, int):
        return v
    if isinstance(v, float):
        if math.isfinite(v):
            return v
        return 'NaN' if math.isnan(v) else ('Infinity' if v > 0 else '-Infinity')
    if isinstance(v, (list, tuple)):
        return [to_safe(x, budget, depth + 1) for x in v]
    if isinstance(v, (set, frozenset)):
        items = [to_safe(x, budget, depth + 1) for x in v]
        return sorted(items, key=canon)
    if isinstance(v, dict):
        return {str(k): to_safe(x, budget, depth + 1) for k, x in v.items()}
    if callable(v):
        return '[Function]'
    if hasattr(v, '__dict__'):
        return {k: to_safe(x, budget, depth + 1) for k, x in vars(v).items() if not k.startswith('_')}
    return repr(v)


# ---------- comparison ----------
def _num(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def canon(v):
    if v is None:
        return 'null'
    if isinstance(v, bool):
        return 'true' if v else 'false'
    if isinstance(v, int):
        return str(v)
    if isinstance(v, float):
        return str(int(v)) if v.is_integer() else repr(v)
    if isinstance(v, str):
        return json.dumps(v)
    if isinstance(v, list):
        return '[' + ','.join(canon(x) for x in v) + ']'
    if isinstance(v, dict):
        return '{' + ','.join(json.dumps(k) + ':' + canon(v[k]) for k in sorted(v)) + '}'
    return json.dumps(str(v))


def deep_equal(a, b, eps=0):
    if _num(a) and _num(b):
        return abs(a - b) <= eps * max(1, abs(b)) if eps else a == b
    if isinstance(a, bool) or isinstance(b, bool):
        return a is b
    if isinstance(a, list):
        return isinstance(b, list) and len(a) == len(b) and all(deep_equal(x, y, eps) for x, y in zip(a, b))
    if isinstance(a, dict):
        return isinstance(b, dict) and a.keys() == b.keys() and all(deep_equal(a[k], b[k], eps) for k in a)
    return a == b


def deep_canon(v):
    # inner lists become multisets (sorted), recursively
    if not isinstance(v, list):
        return v
    return sorted((deep_canon(x) for x in v), key=canon)


def unordered_equal(a, b, deep):
    if not isinstance(a, list) or not isinstance(b, list) or len(a) != len(b):
        return False
    norm = lambda arr: sorted(canon(deep_canon(x) if deep else x) for x in arr)
    return norm(a) == norm(b)


def plain_tree(arr):
    if not arr or arr[0] is None:
        return None
    root = {'val': arr[0], 'left': None, 'right': None}
    q = [root]
    i = 1
    h = 0
    while h < len(q) and i < len(arr):
        n = q[h]
        h += 1
        if i < len(arr) and arr[i] is not None:
            n['left'] = {'val': arr[i], 'left': None, 'right': None}
            q.append(n['left'])
        i += 1
        if i < len(arr) and arr[i] is not None:
            n['right'] = {'val': arr[i], 'left': None, 'right': None}
            q.append(n['right'])
        i += 1
    return root


def inorder(n, out=None):
    out = [] if out is None else out
    if n:
        inorder(n['left'], out)
        out.append(n['val'])
        inorder(n['right'], out)
    return out


def height(n):
    if not n:
        return 0
    l, r = height(n['left']), height(n['right'])
    return -1 if l < 0 or r < 0 or abs(l - r) > 1 else 1 + max(l, r)


# ---------- custom checkers (for problems with many valid answers): (args, actual, expected) -> True | reason ----------
def ck_balanced_bst(args, actual, expected):
    t = plain_tree(actual)
    ino = inorder(t)
    want = sorted(args[0])
    if not deep_equal(ino, want):
        return 'In-order traversal of your tree is ' + json.dumps(ino) + ', expected ' + json.dumps(want)
    return height(t) >= 0 or 'Tree is not height-balanced'


def ck_delete_bst(args, actual, expected):
    want = [v for v in inorder(plain_tree(args[0])) if v != args[1]]
    got = inorder(plain_tree(actual))
    return deep_equal(got, want) or 'In-order traversal is ' + json.dumps(got) + ', expected ' + json.dumps(want)


def ck_one_of(args, actual, expected):
    return any(deep_equal(actual, e) for e in expected) or 'Output is not one of the accepted answers'


def ck_ret_prefix_unordered(args, actual, expected):
    if not isinstance(actual, list) or not actual or actual[0] != expected[0]:
        return 'Returned length is ' + str(actual[0] if isinstance(actual, list) and actual else actual) + ', expected ' + str(expected[0])
    return unordered_equal(actual[1], expected[1], False) or 'First ' + str(expected[0]) + ' elements of the array do not match'


def ck_longest_pal(args, actual, expected):
    if not isinstance(actual, str):
        return 'Expected a string'
    if actual not in args[0]:
        return 'Result is not a substring of the input'
    if actual != actual[::-1]:
        return 'Result is not a palindrome'
    return len(actual) == len(expected) or 'A longer palindromic substring exists (length ' + str(len(expected)) + ')'


def ck_alien_order(args, actual, expected):
    if expected == '':
        return True if actual == '' else 'No valid order exists; expected an empty string'
    words = args[0]
    letters = set(''.join(words))
    if not isinstance(actual, str) or len(actual) != len(letters) or len(set(actual)) != len(letters) or any(c not in letters for c in actual):
        return 'Result must contain each distinct letter exactly once'
    pos = {c: i for i, c in enumerate(actual)}
    for i in range(len(words) - 1):
        a, b = words[i], words[i + 1]
        j = 0
        while j < len(a) and j < len(b) and a[j] == b[j]:
            j += 1
        if j < len(a) and j < len(b) and pos[a[j]] > pos[b[j]]:
            return '"%s" must come before "%s" (from "%s" < "%s")' % (a[j], b[j], a, b)
    return True


def ck_sorted_permutation(args, actual, expected):
    inp = args[0]
    if not isinstance(actual, list):
        return 'Expected an array'
    if len(actual) != len(inp):
        return 'Length changed: got %d, expected %d' % (len(actual), len(inp))
    for i in range(1, len(actual)):
        if actual[i - 1] > actual[i]:
            return 'Not in ascending order at index %d (%s > %s)' % (i, actual[i - 1], actual[i])
    want = sorted(inp)
    for i, w in enumerate(want):
        if actual[i] != w:
            return 'Elements differ from the input (index %d: got %s, expected %s)' % (i, actual[i], w)
    return True


def ck_pair_sum(args, actual, expected):
    nums, target = args
    if not isinstance(actual, list) or len(actual) != 2 or not all(isinstance(x, int) and not isinstance(x, bool) for x in actual):
        return 'Expected two indices, e.g. [0, 3]'
    i, j = actual
    if i < 0 or j < 0 or i >= len(nums) or j >= len(nums):
        return 'Index out of range'
    if i == j:
        return 'The same index was used twice'
    return nums[i] + nums[j] == target or 'nums[%d] + nums[%d] = %s, not %s' % (i, j, nums[i] + nums[j], target)


def ck_topo_order(args, actual, expected):
    n, pre = args
    if isinstance(expected, list) and len(expected) == 0:
        return True if isinstance(actual, list) and len(actual) == 0 else 'Expected an empty array (cycle present)'
    if not isinstance(actual, list) or len(actual) != n:
        return 'Expected an order of %d courses' % n
    pos = {}
    for i, c in enumerate(actual):
        if c in pos or not isinstance(c, int) or c < 0 or c >= n:
            return 'Order is not a permutation of the courses'
        pos[c] = i
    for a, b in pre:
        if pos[b] > pos[a]:
            return 'Course %s must come before %s' % (b, a)
    return True


CHECKERS = {
    'balancedBst': ck_balanced_bst, 'deleteBst': ck_delete_bst, 'oneOf': ck_one_of, 'retPrefixUnordered': ck_ret_prefix_unordered,
    'longestPal': ck_longest_pal, 'alienOrder': ck_alien_order, 'sortedPermutation': ck_sorted_permutation, 'pairSum': ck_pair_sum,
    'topoOrder': ck_topo_order,
}


# ---------- helper classes (LeetCode-style) provided to the learner's code ----------
class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val
        self.next = next


class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right


uses_graph = any(p.get('adapter') == 'graph' for p in spec['params']) or spec['returns'].get('adapter') == 'graph'
uses_random = any(p.get('adapter') == 'randomList' for p in spec['params']) or spec['returns'].get('adapter') == 'randomList'


class GraphNode:
    def __init__(self, val=0, neighbors=None):
        self.val = val
        self.neighbors = neighbors if neighbors is not None else []


class RandomNode:
    def __init__(self, x=0, next=None, random=None):
        self.val = x
        self.next = next
        self.random = random


def build_list(arr):
    head = None
    for v in reversed(arr):
        head = ListNode(v, head)
    return head


def build_tree(arr):
    if not arr or arr[0] is None:
        return None
    root = TreeNode(arr[0])
    q = [root]
    i = 1
    h = 0
    while h < len(q) and i < len(arr):
        n = q[h]
        h += 1
        if i < len(arr) and arr[i] is not None:
            n.left = TreeNode(arr[i])
            q.append(n.left)
        i += 1
        if i < len(arr) and arr[i] is not None:
            n.right = TreeNode(arr[i])
            q.append(n.right)
        i += 1
    return root


def tree_nodes(root):
    out = []
    st = [root] if root else []
    while st:
        n = st.pop()
        out.append(n)
        if n.right:
            st.append(n.right)
        if n.left:
            st.append(n.left)
    return out


def list_nodes(head):
    out = []
    n = head
    while n is not None and len(out) <= MAX_NODES:
        out.append(n)
        n = n.next
    return out


orig_nodes = set()  # ids of nodes handed to the learner's code


def mark(nodes):
    for n in nodes:
        orig_nodes.add(id(n))


def adapt_input(adapter, value, built):
    if not adapter:
        return value
    if adapter == 'list':
        h = build_list(value)
        mark(list_nodes(h))
        return h
    if adapter == 'badVersion':
        return lambda v: v >= value
    if adapter == 'listArray':
        return [build_list(a) for a in value]
    if adapter == 'listCycle':
        vals, pos = value
        head = build_list(vals)
        if pos >= 0 and head:
            ns = list_nodes(head)
            ns[-1].next = ns[pos]
        return head
    if adapter == 'randomList':
        if not value:
            return None
        ns = [RandomNode(v[0]) for v in value]
        for i, n in enumerate(ns):
            n.next = ns[i + 1] if i + 1 < len(ns) else None
            r = value[i][1]
            n.random = None if r is None else ns[r]
        mark(ns)
        return ns[0]
    if adapter == 'tree':
        r = build_tree(value)
        mark(tree_nodes(r))
        return r
    if adapter == 'graph':
        if not value:
            return None
        ns = [GraphNode(i + 1) for i in range(len(value))]
        for i, nb in enumerate(value):
            ns[i].neighbors = [ns[j - 1] for j in nb]
        mark(ns)
        return ns[0]
    if adapter.startswith('nodeOf:'):
        src = built[int(adapter[7:])]
        nodes = tree_nodes(src) if hasattr(src, 'left') else list_nodes(src)
        for n in nodes:
            if n.val == value:
                return n
        raise ValueError('Test data error: node %s not found' % value)
    raise ValueError('Unknown input adapter ' + adapter)


def ser_tree(root):
    if not root:
        return []
    out = []
    q = [root]
    budget = MAX_NODES
    h = 0
    while h < len(q):
        budget -= 1
        if budget <= 0:
            raise ValueError('Tree too large or cyclic')
        n = q[h]
        h += 1
        if n is None:
            out.append(None)
            continue
        out.append(n.val)
        q.append(getattr(n, 'left', None))
        q.append(getattr(n, 'right', None))
    while out and out[-1] is None:
        out.pop()
    return out


def ser_list(head):
    out = []
    seen = set()
    n = head
    while n is not None:
        if id(n) in seen:
            raise ValueError('Returned linked list contains a cycle')
        seen.add(id(n))
        out.append(n.val)
        if len(out) > MAX_NODES:
            raise ValueError('Linked list too long')
        n = n.next
    return out


def adapt_output(adapter, v):
    if not adapter:
        return v
    if adapter == 'list':
        return [] if v is None else ser_list(v)
    if adapter == 'tree':
        return [] if v is None else ser_tree(v)
    if adapter == 'nodeVal':
        return None if v is None else v.val
    if adapter == 'randomList':
        if v is None:
            return []
        ns = list_nodes(v)
        idx = {id(n): i for i, n in enumerate(ns)}
        for n in ns:
            if id(n) in orig_nodes:
                raise ValueError('Returned list reuses nodes from the input; a deep copy is required')
        return [[n.val, (idx[id(n.random)] if id(n.random) in idx else 'foreign') if n.random is not None else None] for n in ns]
    if adapter == 'graph':
        if v is None:
            return []
        seen = {id(v)}
        order = []
        q = [v]
        h = 0
        while h < len(q):
            n = q[h]
            h += 1
            order.append(n)
            for m in n.neighbors:
                if id(m) not in seen:
                    seen.add(id(m))
                    q.append(m)
        for n in order:
            if id(n) in orig_nodes:
                raise ValueError('Returned graph reuses nodes from the input; a deep copy is required')
        order.sort(key=lambda n: n.val)
        return [sorted(m.val for m in n.neighbors) for n in order]
    raise ValueError('Unknown output adapter ' + adapter)


# ---------- load the learner's code ----------
def describe(e):
    return type(e).__name__ + ': ' + str(e)


def fatal(message):
    emit({'t': 'fatal', 'message': message})
    sys.exit(0)


def user_frames(e, limit=3):
    lines = []
    for fs in traceback.extract_tb(e.__traceback__):
        if fs.filename == 'solution.py':
            lines.append('  line %d, in %s' % (fs.lineno, fs.name))
    return lines[-limit:]


ns = {'__name__': 'solution', 'ListNode': ListNode, 'TreeNode': TreeNode}
for _name in typing.__all__:
    if hasattr(typing, _name):
        ns[_name] = getattr(typing, _name)
if uses_graph:
    ns['Node'] = GraphNode
if uses_random:
    ns['Node'] = RandomNode

try:
    compiled = compile(code, 'solution.py', 'exec')
except SyntaxError as e:
    emit({'t': 'compile_error', 'line': e.lineno or 1, 'column': e.offset or 1, 'message': e.msg or 'invalid syntax'})
    sys.exit(0)
except (ValueError, MemoryError, RecursionError) as e:
    emit({'t': 'compile_error', 'line': 1, 'column': 1, 'message': describe(e)})
    sys.exit(0)

sys.setrecursionlimit(6000)
try:
    arm(PER_TEST_S)
    exec(compiled, ns)
    disarm()
except _Timeout:
    fatal('Error while loading your code: time limit exceeded at top level (is there a loop or a call outside a function?)')
except BaseException as e:  # noqa: BLE001 - anything the learner's top-level code raises
    disarm()
    fatal('Error while loading your code: ' + describe(e) + ''.join('\n' + l for l in user_frames(e)))


def find(name):
    if not name:
        return None
    if name in ns and callable(ns[name]):
        return ns[name]
    sol = ns.get('Solution')
    if isinstance(sol, type) and hasattr(sol, name):
        return getattr(sol(), name)
    return None


entry = find(spec['fn'])
entry2 = find(spec.get('fn2'))
if spec['kind'] == 'codec' and entry2 is None:
    fatal('Could not find function "%s". Keep the starter names.' % spec.get('fn2'))
if entry is None:
    fatal('Could not find %s "%s". Keep the starter name.' % ('class' if spec['kind'] == 'design' else 'function', spec['fn']))


def run_design(cls, ops, args):
    out = []
    inst = None
    for i, op in enumerate(ops):
        if i == 0:
            inst = cls(*args[0])
            out.append(None)
            continue
        m = getattr(inst, op, None)
        if not callable(m):
            raise TypeError('Method %s is not defined on %s' % (op, ops[0]))
        out.append(m(*args[i]))
    return out


def run_codec(arg):
    s = entry(arg)
    if not isinstance(s, str):
        raise TypeError('serialize must return a string, got ' + type(s).__name__)
    return entry2(s)


def check(test, actual, args_for_checker):
    expected = test['expected']
    c = spec['compare']
    if c == 'exact':
        return deep_equal(actual, expected), None
    if c == 'float':
        return deep_equal(actual, expected, spec.get('epsilon') or 1e-5), None
    if c == 'unordered':
        return unordered_equal(actual, expected, False), None
    if c == 'unorderedDeep':
        return unordered_equal(actual, expected, True), None
    if c == 'custom':
        fn = CHECKERS.get(spec.get('checker'))
        if not fn:
            raise ValueError('Unknown checker %s' % spec.get('checker'))
        r = fn(args_for_checker, actual, expected)
        return r is True, (None if r is True else str(r))
    raise ValueError('Unknown comparator %s' % c)


# ---------- run tests ----------
t0 = time.monotonic()
emit({'t': 'start', 'total': len(tests)})

for i, test in enumerate(tests):
    rec = {'t': 'test', 'index': i}
    if (time.monotonic() - t0) * 1000 > limits['totalMs']:
        rec['status'] = 'timeout'
        rec['error'] = 'Total time limit exceeded'
        emit(rec)
        continue
    cap.reset()
    orig_nodes.clear()
    args = None
    call = None
    try:
        if spec['kind'] == 'design':
            dargs = json.loads(json.dumps(test['input']['args']))
            for k, a in enumerate(spec.get('ctorAdapters') or []):
                if a and dargs[0]:
                    dargs[0][k] = adapt_input(a, dargs[0][k], dargs[0])
            ops = test['input']['ops']
            call = lambda: run_design(entry, ops, dargs)
        else:
            raw = test['input']
            args = []
            for k, p in enumerate(spec['params']):
                v = raw[k] if k < len(raw) else None
                args.append(adapt_input(p.get('adapter'), json.loads(json.dumps(v)), args))
            if spec['kind'] == 'codec':
                call = lambda: run_codec(args[0])
            else:
                call = lambda: entry(*args)
    except Exception as e:  # noqa: BLE001
        rec['status'] = 'error'
        rec['error'] = 'Test setup failed: ' + describe(e)
        emit(rec)
        continue

    start = time.perf_counter_ns()
    actual_raw = None
    threw = None
    timed_out = False
    try:
        arm(PER_TEST_S)
        actual_raw = call()
        disarm()
    except _Timeout:
        timed_out = True
    except BaseException as e:  # noqa: BLE001
        threw = e
    finally:
        disarm()
    rec['durationMs'] = (time.perf_counter_ns() - start) / 1e6
    text = cap.text()
    rec['stdout'] = text or None

    if timed_out:
        rec['status'] = 'timeout'
        rec['error'] = 'Time limit exceeded (%d ms per test)' % limits['perTestMs']
        emit(rec)
        continue
    if threw is not None:
        if isinstance(threw, (SystemExit, KeyboardInterrupt)):
            threw = RuntimeError('Program tried to exit (%s)' % type(threw).__name__)
        rec['status'] = 'error'
        frames = user_frames(threw)
        if isinstance(threw, MemoryError):
            rec['error'] = 'MemoryError: memory limit exceeded (%d MB)' % limits['memoryMb']
        else:
            rec['error'] = describe(threw) + (('\n' + '\n'.join(frames)) if frames else '')
        emit(rec)
        continue

    try:
        if spec.get('inplace') is not None:
            ip = spec['inplace']
            if spec.get('prefixOfReturn'):
                n = actual_raw if isinstance(actual_raw, int) and not isinstance(actual_raw, bool) else 0
                target = [actual_raw, list(args[ip][:n])]
                adapter = None
            else:
                target = args[ip]
                pa = spec['params'][ip].get('adapter')
                adapter = pa if pa in ('list', 'tree') else None
        else:
            target = actual_raw
            adapter = spec['returns'].get('adapter')
        actual = to_safe(adapt_output(adapter, target))
        expected = test['expected']
        if test.get('noExpected'):
            ok, why = True, None
        else:
            ok, why = check(test, actual, test['input'])
        rec['actual'] = actual
        rec['expected'] = expected
        rec['status'] = 'ran' if test.get('noExpected') else ('passed' if ok else 'failed')
        if why:
            rec['error'] = why
    except Exception as e:  # noqa: BLE001
        rec['status'] = 'error'
        rec['error'] = describe(e)
    line = json.dumps(rec, allow_nan=False, default=str)
    if len(line) > OUT_CAP:
        rec['actual'] = '%d bytes of output (truncated)' % len(line)
    try:
        emit(rec)
    except (ValueError, TypeError) as e:
        emit({'t': 'test', 'index': i, 'status': 'error', 'error': 'Could not report result: ' + describe(e)})
emit({'t': 'done'})
