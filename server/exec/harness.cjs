'use strict';
// AlgoVault test harness. Runs INSIDE the sandboxed child process (bwrap, or node --permission as a fallback).
// Protocol: job JSON arrives on stdin; one result record per line goes to stdout, prefixed with a per-run nonce.
// The user's code runs in a separate vm context so each test can be given a hard CPU timeout.

const fs = require('node:fs');
const vm = require('node:vm');

const MAX_NODES = 200000;
const MAX_STR = 4000;

function readStdin() {
  const chunks = [];
  const buf = Buffer.alloc(65536);
  for (;;) {
    let n;
    try {
      n = fs.readSync(0, buf, 0, buf.length, null);
    } catch (e) {
      if (e.code === 'EAGAIN') continue;
      if (e.code === 'EOF') break;
      throw e;
    }
    if (n === 0) break;
    chunks.push(Buffer.from(buf.subarray(0, n)));
  }
  return Buffer.concat(chunks).toString('utf8');
}

const job = JSON.parse(readStdin());
const { nonce, code, spec, tests, limits } = job;

function emit(rec) {
  fs.writeSync(1, nonce + JSON.stringify(rec) + '\n');
}

// ---------- JSON-safe cloning ----------
function toSafe(v, budget = { n: MAX_NODES }, depth = 0) {
  if (budget.n-- <= 0) throw new Error('Value too large to display');
  if (depth > 200) throw new Error('Value nested too deeply (cycle?)');
  switch (typeof v) {
    case 'undefined': return null;
    case 'number': return Number.isFinite(v) ? v : String(v);
    case 'bigint': return v.toString() + 'n';
    case 'string': case 'boolean': return v;
    case 'function': return '[Function]';
    case 'symbol': return v.toString();
  }
  if (v === null) return null;
  if (Array.isArray(v)) return v.map((x) => toSafe(x, budget, depth + 1));
  if (v instanceof Map) return { '[Map]': [...v].map(([k, x]) => [toSafe(k, budget, depth + 1), toSafe(x, budget, depth + 1)]) };
  if (v instanceof Set) return { '[Set]': [...v].map((x) => toSafe(x, budget, depth + 1)) };
  const out = {};
  for (const k of Object.keys(v)) out[k] = toSafe(v[k], budget, depth + 1);
  return out;
}

// ---------- comparison ----------
function canon(v) { return JSON.stringify(v); }
function deepEqual(a, b, eps) {
  if (typeof a === 'number' && typeof b === 'number') return eps ? Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)) : a === b;
  if (a === b) return true;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i], eps)) return false;
    return true;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) if (!(k in b) || !deepEqual(a[k], b[k], eps)) return false;
    return true;
  }
  return false;
}
function sortedCanon(arr) { return arr.map((x) => [canon(x), x]).sort((p, q) => (p[0] < q[0] ? -1 : p[0] > q[0] ? 1 : 0)); }
function deepCanon(v) {
  // inner arrays become multisets (sorted), recursively
  if (!Array.isArray(v)) return v;
  return sortedCanon(v.map(deepCanon)).map((p) => p[1]);
}
function unorderedEqual(a, b, deep) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  const norm = (arr) => sortedCanon(arr.map((x) => (deep ? deepCanon(x) : x))).map((p) => p[0]);
  const na = norm(a), nb = norm(b);
  return na.every((s, i) => s === nb[i]);
}

function plainTree(arr) {
  if (!arr.length || arr[0] === null) return null;
  const root = { val: arr[0], left: null, right: null }; const q = [root]; let i = 1;
  for (let h = 0; h < q.length && i < arr.length; h++) {
    const n = q[h];
    if (i < arr.length && arr[i] !== null) { n.left = { val: arr[i], left: null, right: null }; q.push(n.left); } i++;
    if (i < arr.length && arr[i] !== null) { n.right = { val: arr[i], left: null, right: null }; q.push(n.right); } i++;
  }
  return root;
}
function inorder(n, out = []) { if (n) { inorder(n.left, out); out.push(n.val); inorder(n.right, out); } return out; }
function height(n) { if (!n) return 0; const l = height(n.left), r = height(n.right); return l < 0 || r < 0 || Math.abs(l - r) > 1 ? -1 : 1 + Math.max(l, r); }

// ---------- custom checkers (for problems with many valid answers) ----------
// signature: (args, actual, expected) => true | string(reason for failure)
const checkers = {
  // 108: any height-balanced BST over the sorted input. args = [nums]; actual = level-order array
  balancedBst: (args, actual) => {
    const t = plainTree(actual); const ino = inorder(t); const want = [...args[0]].sort((a, b) => a - b);
    if (!deepEqual(ino, want)) return 'In-order traversal of your tree is ' + JSON.stringify(ino) + ', expected ' + JSON.stringify(want);
    return height(t) >= 0 || 'Tree is not height-balanced';
  },
  // 450: any valid BST that is the input without the key. args = [treeArray, key]
  deleteBst: (args, actual) => {
    const want = inorder(plainTree(args[0])).filter((v) => v !== args[1]); const got = inorder(plainTree(actual));
    return deepEqual(got, want) || 'In-order traversal is ' + JSON.stringify(got) + ', expected ' + JSON.stringify(want);
  },
  // expected is an array of acceptable answers
  oneOf: (_a, actual, expected) => expected.some((e) => deepEqual(actual, e)) || 'Output is not one of the accepted answers',
  // [k, prefix] results where the prefix may be in any order (e.g. Remove Element)
  retPrefixUnordered: (_a, actual, expected) => {
    if (!Array.isArray(actual) || actual[0] !== expected[0]) return 'Returned length is ' + (actual && actual[0]) + ', expected ' + expected[0];
    return unorderedEqual(actual[1], expected[1], false) || 'First ' + expected[0] + ' elements of the array do not match';
  },
  // 5: any longest palindromic substring. args = [s]; expected = one longest palindrome
  longestPal: (args, actual, expected) => {
    if (typeof actual !== 'string') return 'Expected a string';
    if (!args[0].includes(actual)) return 'Result is not a substring of the input';
    if (actual !== [...actual].reverse().join('')) return 'Result is not a palindrome';
    return actual.length === expected.length || 'A longer palindromic substring exists (length ' + expected.length + ')';
  },
  // 269: any valid alien alphabet. args = [words]; expected '' when no valid order exists
  alienOrder: (args, actual, expected) => {
    if (expected === '') return actual === '' ? true : 'No valid order exists; expected an empty string';
    const words = args[0]; const letters = new Set(words.join('').split(''));
    if (typeof actual !== 'string' || actual.length !== letters.size || new Set(actual.split('')).size !== letters.size || [...actual].some((c) => !letters.has(c))) return 'Result must contain each distinct letter exactly once';
    const pos = new Map([...actual].map((c, i) => [c, i]));
    for (let i = 0; i + 1 < words.length; i++) {
      const a = words[i], b = words[i + 1]; let j = 0; while (j < a.length && j < b.length && a[j] === b[j]) j++;
      if (j < a.length && j < b.length && pos.get(a[j]) > pos.get(b[j])) return `"${a[j]}" must come before "${b[j]}" (from "${a}" < "${b}")`;
    }
    return true;
  },
  // generated challenges: output must be the input sorted ascending (properties: ordered, same length, same elements)
  sortedPermutation: (args, actual) => {
    const input = args[0];
    if (!Array.isArray(actual)) return 'Expected an array';
    if (actual.length !== input.length) return 'Length changed: got ' + actual.length + ', expected ' + input.length;
    for (let i = 1; i < actual.length; i++) if (actual[i - 1] > actual[i]) return 'Not in ascending order at index ' + i + ' (' + actual[i - 1] + ' > ' + actual[i] + ')';
    const want = [...input].sort((a, b) => a - b);
    for (let i = 0; i < want.length; i++) if (actual[i] !== want[i]) return 'Elements differ from the input (index ' + i + ': got ' + actual[i] + ', expected ' + want[i] + ')';
    return true;
  },
  // generated challenges: any pair of DIFFERENT indices whose values sum to the target. args = [nums, target]
  pairSum: (args, actual) => {
    const [nums, target] = args;
    if (!Array.isArray(actual) || actual.length !== 2 || !actual.every((x) => Number.isInteger(x))) return 'Expected two indices, e.g. [0, 3]';
    const [i, j] = actual;
    if (i < 0 || j < 0 || i >= nums.length || j >= nums.length) return 'Index out of range';
    if (i === j) return 'The same index was used twice';
    return nums[i] + nums[j] === target || 'nums[' + i + '] + nums[' + j + '] = ' + (nums[i] + nums[j]) + ', not ' + target;
  },
  // topological order: args = [numCourses, prerequisites]; expected = [] if impossible
  topoOrder: (args, actual, expected) => {
    const [n, pre] = args;
    if (Array.isArray(expected) && expected.length === 0) return Array.isArray(actual) && actual.length === 0 ? true : 'Expected an empty array (cycle present)';
    if (!Array.isArray(actual) || actual.length !== n) return `Expected an order of ${n} courses`;
    const pos = new Map();
    for (let i = 0; i < actual.length; i++) { if (pos.has(actual[i]) || !Number.isInteger(actual[i]) || actual[i] < 0 || actual[i] >= n) return 'Order is not a permutation of the courses'; pos.set(actual[i], i); }
    for (const [a, b] of pre) if (pos.get(b) > pos.get(a)) return `Course ${b} must come before ${a}`;
    return true;
  },
};
try { Object.assign(checkers, require('./checkers.cjs')); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }

// ---------- sandbox context ----------
const outBuf = { s: '', over: false };
const OUT_CAP = (limits.outputKb || 64) * 1024;
function capture(level, ...args) {
  if (outBuf.over) return;
  const line = (level ? level + ': ' : '') + args.map((a) => { if (typeof a === 'string') return a; try { return JSON.stringify(toSafe(a)); } catch { return String(a); } }).join(' ');
  outBuf.s += line + '\n';
  if (outBuf.s.length > OUT_CAP) { outBuf.s = outBuf.s.slice(0, OUT_CAP) + '\n[output truncated]'; outBuf.over = true; }
}

const usesGraph = spec.params.some((p) => p.adapter === 'graph') || spec.returns.adapter === 'graph';
const usesRandom = spec.params.some((p) => p.adapter === 'randomList') || spec.returns.adapter === 'randomList';
const prelude = `
class ListNode { constructor(val, next) { this.val = val === undefined ? 0 : val; this.next = next === undefined ? null : next; } }
class TreeNode { constructor(val, left, right) { this.val = val === undefined ? 0 : val; this.left = left === undefined ? null : left; this.right = right === undefined ? null : right; } }
${usesGraph ? 'class Node { constructor(val, neighbors) { this.val = val === undefined ? 0 : val; this.neighbors = neighbors === undefined ? [] : neighbors; } }' : ''}
${usesRandom ? 'class Node { constructor(val, next, random) { this.val = val === undefined ? 0 : val; this.next = next === undefined ? null : next; this.random = random === undefined ? null : random; } }' : ''}
globalThis.__runDesign = function (Cls, ops, args) {
  const out = []; let inst = null;
  for (let i = 0; i < ops.length; i++) {
    if (i === 0) { inst = new Cls(...args[0]); out.push(null); continue; }
    if (typeof inst[ops[i]] !== 'function') throw new TypeError('Method ' + ops[i] + ' is not defined on ' + ops[0]);
    const r = inst[ops[i]](...args[i]);
    out.push(r === undefined ? null : r);
  }
  return out;
};
`;

// ---------- execution tracing (only active when the job is a trace job) ----------
const TRACE = { on: false, events: [], frames: [], bytes: 0, truncated: false, MAX_EVENTS: 3000, MAX_BYTES: 3_000_000 };
const tagOf = (v) => Object.prototype.toString.call(v).slice(8, -1); // works across vm realms
function snap(v, b, seen) {
  if (v === undefined) return { $: 'undefined' };
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : { $: String(v) };
  if (typeof v === 'string') return v.length > 200 ? v.slice(0, 200) + '…' : v;
  if (typeof v === 'bigint') return { $: 'bigint', v: v.toString() };
  if (typeof v === 'function') return { $: 'fn', name: v.name || '' };
  if (typeof v === 'symbol') return { $: 'symbol' };
  if (seen.has(v)) return { $: 'ref' };
  if (b.n <= 0) return { $: '…' };
  b.n--; seen.add(v);
  let out;
  const tag = tagOf(v);
  if (Array.isArray(v)) {
    const lim = Math.min(v.length, 300);
    out = []; for (let i = 0; i < lim; i++) out.push(snap(v[i], b, seen));
    if (v.length > lim) out.push({ $: 'more', n: v.length - lim });
  } else if (tag === 'Map') {
    const entries = []; let i = 0;
    for (const [k, x] of v) { if (i++ >= 200) { entries.push([{ $: 'more' }, { $: 'more', n: v.size - 200 }]); break; } entries.push([snap(k, b, seen), snap(x, b, seen)]); }
    out = { $: 'Map', entries };
  } else if (tag === 'Set') {
    const items = []; let i = 0;
    for (const x of v) { if (i++ >= 200) { items.push({ $: 'more', n: v.size - 200 }); break; } items.push(snap(x, b, seen)); }
    out = { $: 'Set', items };
  } else if (ArrayBuffer.isView(v)) {
    out = Array.prototype.slice.call(v, 0, 300).map((x) => x);
  } else {
    const fields = {}; let n = 0;
    for (const k of Object.keys(v)) { if (n++ >= 40) break; fields[k] = snap(v[k], b, seen); }
    const ctor = v.constructor && v.constructor.name;
    out = { $: 'obj', cls: ctor && ctor !== 'Object' ? ctor : undefined, f: fields };
  }
  seen.delete(v);
  return out;
}
function snapScope(scope) {
  const vars = {}; const b = { n: 1500 };
  for (const [name, thunk] of scope) {
    if (Object.prototype.hasOwnProperty.call(vars, name)) continue;
    try { vars[name] = snap(thunk(), b, new Set()); } catch { /* temporal dead zone / not yet declared: leave out */ }
  }
  return vars;
}
function pushEvent(ev) {
  if (TRACE.truncated) return;
  const len = JSON.stringify(ev).length;
  if (TRACE.events.length >= TRACE.MAX_EVENTS || TRACE.bytes + len > TRACE.MAX_BYTES) { TRACE.truncated = true; return; }
  TRACE.bytes += len; TRACE.events.push(ev);
}
const traceApi = job.trace ? {
  __t: (line, scope) => { if (TRACE.on) pushEvent({ k: 'step', line, depth: TRACE.frames.length, vars: snapScope(scope) }); },
  __enter: (name, line, scope) => { if (!TRACE.on) return; TRACE.frames.push({ name, line, returned: false }); pushEvent({ k: 'call', name, line, depth: TRACE.frames.length, vars: snapScope(scope) }); },
  __ret: (value, line, scope) => {
    if (TRACE.on) { const fr = TRACE.frames[TRACE.frames.length - 1]; if (fr) fr.returned = true; pushEvent({ k: 'ret', line, depth: TRACE.frames.length, value: snap(value, { n: 500 }, new Set()), vars: snapScope(scope) }); }
    return value;
  },
  __exit: () => {
    if (!TRACE.on) return;
    const fr = TRACE.frames.pop();
    if (fr && !fr.returned) pushEvent({ k: 'ret', line: fr.line, depth: TRACE.frames.length + 1, implicit: true, value: { $: 'undefined' }, vars: {} });
  },
} : {};
const context = vm.createContext({
  ...traceApi,
  console: { log: (...a) => capture('', ...a), info: (...a) => capture('', ...a), debug: (...a) => capture('', ...a), warn: (...a) => capture('warn', ...a), error: (...a) => capture('error', ...a), table: (...a) => capture('', ...a), dir: (...a) => capture('', ...a) },
  require: () => { throw new Error('require()/import is not available in AlgoVault; write self-contained code.'); },
});
vm.runInContext(prelude, context);
const C = (name) => vm.runInContext(`typeof ${name} === 'undefined' ? undefined : ${name}`, context);
const ListNode = C('ListNode'), TreeNode = C('TreeNode'), NodeCls = C('Node');

// ---------- adapters ----------
function buildList(arr) { let head = null; for (let i = arr.length - 1; i >= 0; i--) head = new ListNode(arr[i], head); return head; }
function buildTree(arr) {
  if (!arr.length || arr[0] === null) return null;
  const root = new TreeNode(arr[0]); const q = [root]; let i = 1;
  for (let h = 0; h < q.length && i < arr.length; h++) {
    const n = q[h];
    if (i < arr.length && arr[i] !== null) { n.left = new TreeNode(arr[i]); q.push(n.left); } i++;
    if (i < arr.length && arr[i] !== null) { n.right = new TreeNode(arr[i]); q.push(n.right); } i++;
  }
  return root;
}
function treeNodes(root) { const out = []; const st = root ? [root] : []; while (st.length) { const n = st.pop(); out.push(n); if (n.right) st.push(n.right); if (n.left) st.push(n.left); } return out; }
function listNodes(head) { const out = []; for (let n = head; n && out.length <= MAX_NODES; n = n.next) out.push(n); return out; }
const origNodes = new Set();

function adaptInput(adapter, value, built) {
  if (!adapter) return value;
  if (adapter === 'list') { const h = buildList(value); listNodes(h).forEach((n) => origNodes.add(n)); return h; }
  if (adapter === 'badVersion') return (v) => v >= value;
  if (adapter === 'listArray') return value.map((a) => buildList(a));
  if (adapter === 'listCycle') {
    const [vals, pos] = value; const head = buildList(vals);
    if (pos >= 0 && head) { const ns = listNodes(head); ns[ns.length - 1].next = ns[pos]; }
    return head;
  }
  if (adapter === 'randomList') {
    if (!value.length) return null;
    const ns = value.map(([v]) => new NodeCls(v));
    ns.forEach((n, i) => { n.next = ns[i + 1] || null; const r = value[i][1]; n.random = r === null ? null : ns[r]; origNodes.add(n); });
    return ns[0];
  }
  if (adapter === 'tree') { const r = buildTree(value); treeNodes(r).forEach((n) => origNodes.add(n)); return r; }
  if (adapter === 'graph') {
    if (!value.length) return null;
    const ns = value.map((_, i) => new NodeCls(i + 1));
    value.forEach((nb, i) => { ns[i].neighbors = nb.map((j) => ns[j - 1]); });
    ns.forEach((n) => origNodes.add(n));
    return ns[0];
  }
  if (adapter.startsWith('nodeOf:')) {
    const src = built[Number(adapter.slice(7))];
    const nodes = src && src.left !== undefined ? treeNodes(src) : listNodes(src);
    const hit = nodes.find((n) => n.val === value);
    if (!hit) throw new Error('Test data error: node ' + value + ' not found');
    return hit;
  }
  throw new Error('Unknown input adapter ' + adapter);
}

function serTree(root) {
  if (!root) return [];
  const out = []; const q = [root]; let budget = MAX_NODES;
  for (let h = 0; h < q.length; h++) {
    if (budget-- <= 0) throw new Error('Tree too large or cyclic');
    const n = q[h];
    if (n === null) { out.push(null); continue; }
    out.push(n.val); q.push(n.left || null, n.right || null);
  }
  while (out.length && out[out.length - 1] === null) out.pop();
  return out;
}
function serList(head) {
  const out = []; const seen = new Set();
  for (let n = head; n; n = n.next) {
    if (seen.has(n)) throw new Error('Returned linked list contains a cycle');
    seen.add(n); out.push(n.val);
    if (out.length > MAX_NODES) throw new Error('Linked list too long');
  }
  return out;
}
function adaptOutput(adapter, v) {
  if (!adapter) return v;
  if (adapter === 'list') return v === null || v === undefined ? [] : serList(v);
  if (adapter === 'tree') return v === null || v === undefined ? [] : serTree(v);
  if (adapter === 'nodeVal') return v === null || v === undefined ? null : v.val;
  if (adapter === 'randomList') {
    if (v === null || v === undefined) return [];
    const ns = listNodes(v); const idx = new Map(ns.map((n, i) => [n, i]));
    for (const n of ns) if (origNodes.has(n)) throw new Error('Returned list reuses nodes from the input; a deep copy is required');
    return ns.map((n) => [n.val, n.random ? (idx.has(n.random) ? idx.get(n.random) : 'foreign') : null]);
  }
  if (adapter === 'graph') {
    if (v === null || v === undefined) return [];
    const seen = new Map(); const order = []; const q = [v]; seen.set(v, 0);
    while (q.length) { const n = q.shift(); order.push(n); for (const m of n.neighbors) if (!seen.has(m)) { seen.set(m, 1); q.push(m); } }
    for (const n of order) if (origNodes.has(n)) throw new Error('Returned graph reuses nodes from the input; a deep copy is required');
    order.sort((a, b) => a.val - b.val);
    return order.map((n) => n.neighbors.map((m) => m.val).sort((a, b) => a - b));
  }
  throw new Error('Unknown output adapter ' + adapter);
}

// ---------- load user code ----------
function describe(e) {
  if (e && typeof e === 'object') {
    const m = e.message !== undefined ? String(e.message) : String(e);
    return (e.name ? e.name + ': ' : '') + m;
  }
  return String(e);
}
function fatal(message) { emit({ t: 'fatal', message }); process.exit(0); }

let entry, entry2;
try {
  const wrapped = `(function(exports, module){\n${code}\n;return [(typeof ${spec.fn} !== 'undefined') ? ${spec.fn} : (exports && exports.${spec.fn}), ${spec.fn2 ? `(typeof ${spec.fn2} !== 'undefined') ? ${spec.fn2} : (exports && exports.${spec.fn2})` : 'undefined'}];\n})`;
  const script = new vm.Script(wrapped, { filename: 'solution.js' });
  const factory = script.runInContext(context, { timeout: limits.perTestMs });
  const mod = { exports: {} };
  const found = factory.call(undefined, mod.exports, mod);
  entry = found[0]; entry2 = found[1];
} catch (e) {
  fatal('Error while loading your code: ' + describe(e));
}
if (spec.kind === 'codec' && typeof entry2 !== 'function') fatal(`Could not find function "${spec.fn2}". Keep the starter names.`);
if (typeof entry !== 'function') {
  fatal(`Could not find ${spec.kind === 'design' ? 'class' : 'function'} "${spec.fn}". Keep the starter name.`);
}
context.__entry = entry; context.__entry2 = entry2;

// ---------- run tests ----------
const callFn = new vm.Script('__entry.apply(undefined, __args)');
const callDesign = new vm.Script('__runDesign(__entry, __ops, __args)');
const callCodec = new vm.Script("(function(){ var s = __entry(__args[0]); if (typeof s !== 'string') throw new TypeError('serialize must return a string, got ' + typeof s); return __entry2(s); })()");
const t0 = Date.now();
emit({ t: 'start', total: tests.length });

for (let i = 0; i < tests.length; i++) {
  const test = tests[i];
  const rec = { t: 'test', index: i };
  if (Date.now() - t0 > limits.totalMs) { rec.status = 'timeout'; rec.error = 'Total time limit exceeded'; emit(rec); continue; }
  outBuf.s = ''; outBuf.over = false; origNodes.clear();
  let args;
  try {
    if (spec.kind === 'design') {
      const dargs = JSON.parse(JSON.stringify(test.input.args));
      (spec.ctorAdapters || []).forEach((a, k) => { if (a && dargs[0]) dargs[0][k] = adaptInput(a, dargs[0][k], dargs[0]); });
      context.__ops = test.input.ops; context.__args = dargs;
    } else {
      const raw = test.input;
      args = [];
      spec.params.forEach((p, k) => { args[k] = adaptInput(p.adapter, JSON.parse(JSON.stringify(raw[k] === undefined ? null : raw[k])), args); });
      context.__args = args;
    }
  } catch (e) {
    rec.status = 'error'; rec.error = 'Test setup failed: ' + describe(e); emit(rec); continue;
  }

  const start = process.hrtime.bigint();
  let actualRaw, threw = null, timedOut = false;
  if (job.trace) { TRACE.events = []; TRACE.frames = []; TRACE.bytes = 0; TRACE.truncated = false; TRACE.on = true; }
  try {
    actualRaw = (spec.kind === 'design' ? callDesign : spec.kind === 'codec' ? callCodec : callFn).runInContext(context, { timeout: limits.perTestMs });
  } catch (e) {
    if (e && e.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') timedOut = true; else threw = e;
  }
  TRACE.on = false;
  if (job.trace) { rec.trace = TRACE.events; rec.traceTruncated = TRACE.truncated; }
  rec.durationMs = Number(process.hrtime.bigint() - start) / 1e6;
  rec.stdout = outBuf.s || undefined;

  if (timedOut) { rec.status = 'timeout'; rec.error = `Time limit exceeded (${limits.perTestMs} ms per test)`; emit(rec); continue; }
  if (threw) {
    rec.status = 'error';
    rec.error = describe(threw) + (threw && threw.stack ? '\n' + String(threw.stack).split('\n').filter((l) => l.includes('solution.js')).slice(0, 3).join('\n') : '');
    emit(rec); continue;
  }

  try {
    const target = spec.inplace !== undefined
      ? (spec.prefixOfReturn ? [actualRaw, Array.prototype.slice.call(args[spec.inplace], 0, actualRaw)] : args[spec.inplace])
      : actualRaw;
    const adapter = spec.inplace !== undefined && !spec.prefixOfReturn ? (spec.params[spec.inplace].adapter === 'list' ? 'list' : spec.params[spec.inplace].adapter === 'tree' ? 'tree' : undefined) : (spec.prefixOfReturn ? undefined : spec.returns.adapter);
    const actual = toSafe(adaptOutput(adapter, target));
    const expected = test.expected;
    let ok, why;
    if (test.noExpected) { ok = true; } else switch (spec.compare) {
      case 'exact': ok = deepEqual(actual, expected); break;
      case 'float': ok = deepEqual(actual, expected, spec.epsilon || 1e-5); break;
      case 'unordered': ok = unorderedEqual(actual, expected, false); break;
      case 'unorderedDeep': ok = unorderedEqual(actual, expected, true); break;
      case 'custom': {
        const fn = checkers[spec.checker];
        if (!fn) throw new Error('Unknown checker ' + spec.checker);
        const r = fn(test.input, actual, expected);
        ok = r === true; why = ok ? undefined : String(r);
        break;
      }
      default: throw new Error('Unknown comparator ' + spec.compare);
    }
    rec.actual = actual; rec.expected = expected;
    rec.status = test.noExpected ? 'ran' : (ok ? 'passed' : 'failed');
    if (why) rec.error = why;
  } catch (e) {
    rec.status = 'error'; rec.error = describe(e);
  }
  const line = JSON.stringify(rec);
  if (line.length > (limits.outputKb || 64) * 1024) { rec.actual = String(line.length) + ' bytes of output (truncated)'; }
  emit(rec);
}
emit({ t: 'done' });
