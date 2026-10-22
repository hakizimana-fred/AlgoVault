'use strict';
// AlgoVault desktop shell (Electron). It is a thin window around the same local service the web version uses:
// nothing about learning, storage or code execution lives here, so the web and desktop apps cannot drift apart.

const { app, BrowserWindow, Menu, dialog, shell, session, nativeTheme } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { ensureService } = require('./service.cjs');

const SMOKE = process.env.ALGOVAULT_DESKTOP_SMOKE === '1';
const packaged = app.isPackaged;
const ROOT = packaged ? path.join(process.resourcesPath, 'service') : path.join(__dirname, '..');
const BUNDLED_NODE = packaged ? path.join(process.resourcesPath, 'runtime', 'node') : undefined;

// Chromium's sandbox needs either a setuid helper or unprivileged user namespaces. Ubuntu 24.04 restricts the latter
// by default, which makes Electron refuse to start. Fall back to --no-sandbox ONLY in that situation. The renderer only
// ever loads this app's own loopback origin (navigation elsewhere is blocked below), under a strict CSP.
function sandboxUsable() {
  try {
    const helper = path.join(path.dirname(process.execPath), 'chrome-sandbox');
    const st = fs.statSync(helper); if (st.uid === 0 && (st.mode & 0o4000)) return true;
  } catch { /* no helper */ }
  try { if (fs.readFileSync('/proc/sys/kernel/apparmor_restrict_unprivileged_userns', 'utf8').trim() === '1') return false; } catch { /* file absent: not restricted */ }
  try { if (fs.readFileSync('/proc/sys/kernel/unprivileged_userns_clone', 'utf8').trim() === '0') return false; } catch { /* absent */ }
  return true;
}
const noSandbox = process.platform === 'linux' && !sandboxUsable();
if (noSandbox) app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-features', 'Translate,MediaRouter');

let service = null; let win = null; let quitting = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) { app.quit(); } else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
}

function fatal(title, detail) {
  if (SMOKE) { console.error(JSON.stringify({ ok: false, title, detail })); app.exit(1); return; }
  dialog.showErrorBox(title, detail); app.exit(1);
}

function buildMenu(origin) {
  const dev = !packaged;
  const tpl = [
    { label: 'File', submenu: [
      { label: 'Open Data Folder', click: () => { const d = process.env.ALGOVAULT_DATA_DIR || path.join(process.env.XDG_DATA_HOME || path.join(require('node:os').homedir(), '.local', 'share'), 'algovault'); void shell.openPath(d); } },
      { label: 'Open in Browser', click: () => void shell.openExternal(origin) },
      { type: 'separator' }, { role: 'quit' },
    ] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'reload' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }, ...(dev ? [{ type: 'separator' }, { role: 'toggleDevTools' }] : [])] },
    { label: 'Help', submenu: [{ label: `AlgoVault ${app.getVersion()} — runs entirely on this computer`, enabled: false }, { label: service && service.owned ? `Local service on port ${service.port}` : 'Using an already running AlgoVault service', enabled: false }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

function lockDown(origin) {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false)); // no camera, microphone, geolocation, notifications…
  ses.setPermissionCheckHandler(() => false);
  app.on('web-contents-created', (_e, wc) => {
    wc.on('will-navigate', (e, url) => { if (!url.startsWith(origin)) { e.preventDefault(); openExternalIfSafe(url); } });
    wc.setWindowOpenHandler(({ url }) => { openExternalIfSafe(url); return { action: 'deny' }; });
    wc.on('will-attach-webview', (e) => e.preventDefault());
  });
}
// The only external links in the app point at leetcode.com (and need internet). Anything else is refused.
function openExternalIfSafe(url) { try { const u = new URL(url); if (u.protocol === 'https:' && (u.hostname === 'leetcode.com' || u.hostname.endsWith('.leetcode.com'))) void shell.openExternal(url); } catch { /* ignore malformed URLs */ } }

async function createWindow(url) {
  const dark = nativeTheme.shouldUseDarkColors;
  win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 900, minHeight: 600, show: false, title: 'AlgoVault', backgroundColor: dark ? '#0e1015' : '#f4f5f8',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: !noSandbox, spellcheck: false, webviewTag: false, devTools: !packaged },
  });
  win.once('ready-to-show', () => { if (!SMOKE) win.show(); });
  win.on('closed', () => { win = null; });
  // Keep the page title stable in the window frame
  win.webContents.on('page-title-updated', (e) => e.preventDefault());
  win.webContents.on('render-process-gone', (_e, d) => { if (!quitting) fatal('AlgoVault window crashed', `The window process ended (${d.reason}). Restart the app; your work is saved.`); });
  win.webContents.on('did-fail-load', (_e, code, desc, failedUrl, isMain) => { if (isMain && !quitting) fatal('Could not load AlgoVault', `${desc} (${code}) while loading ${failedUrl}`); });
  await win.loadURL(url);
}

async function smoke() {
  // Used by tests: prove the window loads the real UI, then quit.
  const wc = win.webContents;
  await new Promise((r) => setTimeout(r, 1500));
  const info = await wc.executeJavaScript(`(async () => ({
    title: document.title, nav: [...document.querySelectorAll('nav a')].map(a => a.textContent.trim()),
    api: await fetch('/api/status').then(r => r.json()).then(s => ({ app: s.app, isolated: s.isolated })),
    nodeLeak: typeof require !== 'undefined' || typeof process !== 'undefined',
    csp: !!document.querySelector('#root, #main')
  }))()`);
  console.log(JSON.stringify({ ok: true, origin: service.url, owned: service.owned, noSandbox, ...info }));
}

async function main() {
  await app.whenReady();
  try {
    service = await ensureService({ root: ROOT, bundledNode: BUNDLED_NODE, preferredPort: Number(process.env.ALGOVAULT_PORT || 4873), onLog: (l) => { if (!SMOKE) console.log(l); } });
  } catch (e) { return fatal('AlgoVault could not start its local service', String(e && e.message || e)); }
  const origin = new URL(service.url).origin;
  lockDown(origin); buildMenu(origin);
  try { await createWindow(service.url); } catch (e) { return fatal('Could not open AlgoVault', String(e && e.message || e)); }
  if (SMOKE) { try { await smoke(); app.quit(); } catch (e) { fatal('Smoke test failed', String(e)); } }
}

app.on('window-all-closed', () => app.quit());
app.on('before-quit', (e) => {
  if (quitting) return; quitting = true;
  if (service && service.owned) { e.preventDefault(); service.stop().finally(() => app.exit(0)); } // let the service checkpoint its database
});

if (gotLock) void main();
