'use strict';
// Starts (or reuses) the local AlgoVault service for the desktop shell. No Electron APIs here, so it is unit-testable.
//
// - If an AlgoVault service that serves the UI already answers on the preferred port (e.g. the web version is running), it is reused and
//   is NOT stopped when the desktop window closes. Both versions then share one database and one set of preferences.
// - Otherwise a child process is started on a real Node binary (not Electron: the sandbox needs a plain node), on the
//   preferred port if free (keeps browser/desktop preferences shared) or any free loopback port.

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

const MIN_NODE = [22, 13];

function get(url, timeoutMs = 1000) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let body = ''; res.setEncoding('utf8'); res.on('data', (c) => { if (body.length < 20000) body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body })); res.on('error', () => resolve(null));
    });
    req.on('error', () => resolve(null)); req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

async function isAlgoVault(port) {
  const r = await get(`http://127.0.0.1:${port}/api/status`);
  if (!r || r.status !== 200) return false;
  try { return JSON.parse(r.body).app === 'AlgoVault'; } catch { return false; }
}

/** A service started without --serve-ui (e.g. `pnpm dev:api`, whose UI lives on the Vite dev server) cannot be shown in a window. */
async function servesUi(port) {
  const r = await get(`http://127.0.0.1:${port}/`);
  return !!r && r.status === 200 && r.body.includes('id="root"');
}

function portFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer(); s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });
}
function anyFreePort() {
  return new Promise((resolve, reject) => { const s = net.createServer(); s.once('error', reject); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
}

/** Finds a usable Node >= 22.13: explicit env, a bundled runtime, then PATH. Returns { path, version } or throws. */
function findNode({ bundled, env = process.env } = {}) {
  const candidates = [env.ALGOVAULT_NODE, bundled, 'node'].filter(Boolean);
  const problems = [];
  for (const c of candidates) {
    if (c !== 'node' && !fs.existsSync(c)) { problems.push(`${c}: not found`); continue; }
    const r = spawnSync(c, ['-p', 'process.versions.node'], { encoding: 'utf8', timeout: 5000 });
    if (r.status !== 0) { problems.push(`${c}: cannot run`); continue; }
    const v = r.stdout.trim(); const [maj, min] = v.split('.').map(Number);
    if (maj > MIN_NODE[0] || (maj === MIN_NODE[0] && min >= MIN_NODE[1])) return { path: c, version: v };
    problems.push(`${c}: Node ${v} is too old (need ${MIN_NODE.join('.')}+)`);
  }
  throw new Error(`No suitable Node.js found. ${problems.join('; ')}. Install Node ${MIN_NODE.join('.')} or newer, or set ALGOVAULT_NODE.`);
}

/**
 * @param {object} o
 * @param {string} o.root         directory containing server/, shared/, catalog/, dist/
 * @param {number} [o.preferredPort=4873]
 * @param {string} [o.bundledNode]
 * @param {string} [o.dataDir]    passed as ALGOVAULT_DATA_DIR
 * @param {(line: string) => void} [o.onLog]
 * @param {number} [o.startTimeoutMs=20000]
 */
async function ensureService(o) {
  const preferred = o.preferredPort ?? 4873;
  if ((await isAlgoVault(preferred)) && (await servesUi(preferred))) return { url: `http://127.0.0.1:${preferred}/`, port: preferred, owned: false, stop: async () => {}, log: () => '' };

  const node = findNode({ bundled: o.bundledNode });
  const port = (await portFree(preferred)) ? preferred : await anyFreePort();
  const entry = path.join(o.root, 'server', 'main.ts');
  if (!fs.existsSync(entry)) throw new Error(`Service files not found at ${entry}`);
  if (!fs.existsSync(path.join(o.root, 'dist', 'index.html'))) throw new Error(`The UI has not been built (missing ${path.join(o.root, 'dist', 'index.html')}). Run "pnpm build".`);
  const env = { ...process.env, ALGOVAULT_PORT: String(port) }; if (o.dataDir) env.ALGOVAULT_DATA_DIR = o.dataDir;
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(node.path, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', entry, '--serve-ui'], { cwd: o.root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const lines = []; let exited = null;
  const feed = (buf) => { for (const l of buf.toString('utf8').split('\n')) if (l.trim()) { lines.push(l); if (lines.length > 200) lines.shift(); o.onLog?.(l); } };
  child.stdout.on('data', feed); child.stderr.on('data', feed);
  child.on('exit', (code, signal) => { exited = { code, signal }; });
  child.on('error', (e) => { exited = { code: null, signal: null, error: e.message }; });

  const deadline = Date.now() + (o.startTimeoutMs ?? 20000);
  while (Date.now() < deadline) {
    if (exited) throw new Error(`The service exited during start-up (code ${exited.code}${exited.error ? `, ${exited.error}` : ''}).\n${lines.slice(-15).join('\n')}`);
    if (await isAlgoVault(port)) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  if (!(await isAlgoVault(port))) { try { child.kill('SIGKILL'); } catch { /* gone */ } throw new Error(`The service did not become ready within ${(o.startTimeoutMs ?? 20000) / 1000}s.\n${lines.slice(-15).join('\n')}`); }

  const stop = () => new Promise((resolve) => {
    if (exited) return resolve();
    const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } }, 4000);
    child.once('exit', () => { clearTimeout(t); resolve(); });
    try { child.kill('SIGTERM'); } catch { resolve(); } // the service checkpoints the database on SIGTERM
  });
  return { url: `http://127.0.0.1:${port}/`, port, owned: true, node, stop, log: () => lines.join('\n'), pid: child.pid };
}

module.exports = { ensureService, findNode, isAlgoVault, servesUi, portFree };
