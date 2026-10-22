'use strict';
// Starts the Electron app. Chromium decides about its sandbox BEFORE any JavaScript of the app runs, so --no-sandbox cannot
// be added from main.cjs; it has to be on the command line. This launcher therefore starts Electron normally and, only if
// Chromium aborts because its sandbox is unusable (typical on Ubuntu 24.04 and other systems that restrict unprivileged
// user namespaces without a setuid helper), starts it again with --no-sandbox. Nothing else about the app changes.
//
// Environment: ALGOVAULT_NO_SANDBOX=1 forces the flag; ALGOVAULT_ELECTRON_ARGS adds extra Electron arguments (used by tests).

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

// Packaged: <root>/resources/app/launch.cjs next to <root>/algovault-bin. Development: node_modules/electron.
const packaged = path.basename(path.dirname(__dirname)) === 'resources';
const bin = packaged ? path.resolve(__dirname, '..', '..', 'algovault-bin') : require('electron');
const appArgs = packaged ? [] : [path.join(__dirname, 'main.cjs')];
const extra = (process.env.ALGOVAULT_ELECTRON_ARGS || '').split(/\s+/).filter(Boolean);
const SANDBOX_FATAL = /(SUID sandbox helper|setuid_sandbox_host|No usable sandbox|sandbox_linux|namespace sandbox)/i;

function helperIsSetuidRoot() { try { const st = fs.statSync(path.join(path.dirname(bin), 'chrome-sandbox')); return st.uid === 0 && (st.mode & 0o4000) !== 0; } catch { return false; } }

function run(noSandbox) {
  return new Promise((resolve) => {
    const args = [...(noSandbox ? ['--no-sandbox'] : []), ...extra, ...appArgs, ...process.argv.slice(2)];
    const child = spawn(bin, args, { stdio: ['inherit', 'inherit', 'pipe'], env: process.env });
    let sandboxFatal = false;
    child.stderr.on('data', (c) => { const s = c.toString('utf8'); if (SANDBOX_FATAL.test(s)) sandboxFatal = true; process.stderr.write(c); });
    for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { try { child.kill(sig); } catch { /* already gone */ } });
    child.on('error', (e) => { console.error(`[algovault] could not start Electron at ${bin}: ${e.message}`); resolve({ code: 127, sandboxFatal: false }); });
    child.on('exit', (code, signal) => resolve({ code: code ?? (signal ? 128 : 0), signal, sandboxFatal }));
  });
}

(async () => {
  if (!fs.existsSync(bin)) { console.error(`[algovault] Electron binary not found: ${bin}\nRun: node node_modules/electron/install.js`); process.exit(127); }
  const force = process.env.ALGOVAULT_NO_SANDBOX === '1';
  const first = await run(force);
  if (first.sandboxFatal && !force) {
    if (helperIsSetuidRoot()) console.error('[algovault] The Chromium sandbox helper exists but could not be used.');
    console.error('[algovault] Chromium cannot create its sandbox on this system (unprivileged user namespaces are restricted). Retrying without the Chromium sandbox; your code is still run inside bubblewrap by the local service. See docs/DESKTOP.md.');
    const second = await run(true); process.exit(second.code);
  }
  process.exit(first.code);
})();
