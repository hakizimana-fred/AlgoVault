# AlgoVault desktop app (Electron)

The desktop app is a native window around the **same local service** the web version uses. Nothing about learning,
storage or code execution lives in the shell, so the two cannot drift apart, and they can share one database.

```
Electron window  ──►  http://127.0.0.1:<port>/   (loopback only, strict CSP)
                          │
                 local Node service  ──►  SQLite (~/.local/share/algovault)
                          │
                 bubblewrap sandbox for your code
```

## Run it from the repository

```bash
pnpm install          # downloads Electron (~130 MB) once; the app itself never needs the internet
pnpm desktop          # builds the UI, then opens the desktop window
pnpm desktop:run      # same, without rebuilding the UI
pnpm start            # the web version in your own browser: http://127.0.0.1:4873
```

If an AlgoVault service is already running on port 4873 (for example the web version), the desktop window **reuses it**,
shows the same data, and leaves it running when you close the window. Otherwise it starts its own service, preferring
port 4873 (so browser and desktop share preferences such as the panel layout) and any free port if that is taken,
and stops it when you quit (the service checkpoints the database first).

## Package it (Linux x64)

```bash
node node_modules/electron/install.js   # only if the Electron binary was not downloaded
pnpm package:desktop
```

Produces, in `release/`:

| File | What it is |
|---|---|
| `algovault-desktop-<ver>-linux-x64/` | runnable folder: `./algovault` (launcher script; the Electron binary is `algovault-bin`) |
| `algovault-desktop-<ver>-linux-x64.tar.gz` | the same folder as a tarball |
| `algovault_<ver>_amd64.deb` | installable package: `sudo apt install ./algovault_<ver>_amd64.deb` |

The package contains the Electron runtime, the UI bundle, the local service, the catalog and a bundled Node (≥ 22.13)
that runs the service. No packaging tool is needed; `dpkg-deb` is used for the `.deb` when present.

Requirements on the target machine: `bubblewrap` (for code isolation; without it the app says so and falls back to a
degraded mode), plus the usual GTK/NSS libraries (declared as `.deb` dependencies).

## Security notes

- The window loads only the app's own loopback origin. Navigation elsewhere is blocked; the only external links allowed
  are `https://leetcode.com/…` (opened in your normal browser, needs internet).
- `contextIsolation` on, `nodeIntegration` off, no preload script, no `<webview>`, all permission requests (camera,
  microphone, location, notifications…) denied, DevTools only in development builds.
- **Chromium sandbox on Ubuntu 24.04 and similar:** Chromium's renderer sandbox needs unprivileged user namespaces (or a
  setuid helper), which some systems restrict. Chromium decides this *before any app code runs*, so the app cannot fix it
  from inside: it aborts with `The SUID sandbox helper binary was found, but is not configured correctly`. Therefore the app
  is always started through `desktop/launch.cjs` (`pnpm desktop`, and the installed `algovault` command). It starts Electron
  normally and, only if Chromium aborts because of its sandbox, starts it again once with `--no-sandbox` and says so.
  The renderer still only loads the app's own origin under its CSP, and your *code* is run by the service inside
  bubblewrap, not by Electron. To keep the Chromium sandbox instead, allow user namespaces for the app (an AppArmor
  profile) or run `sudo chown root chrome-sandbox && sudo chmod 4755 chrome-sandbox` in the app folder.
  `ALGOVAULT_NO_SANDBOX=1` forces the flag from the start.
- The service runs on a normal Node binary, not on Electron's Node, because the code sandbox binds a plain `node`.

## Where things are

- `desktop/launch.cjs` starts Electron and retries with `--no-sandbox` if Chromium cannot sandbox itself
- `desktop/main.cjs` window, menu, lock-down, lifecycle
- `desktop/service.cjs` finds Node, reuses or starts the service, waits for readiness, stops it (unit-tested)
- `scripts/package-desktop.sh` packaging
- `tests/desktop-service.test.ts` service manager tests (run with `pnpm test`)
- `tests/desktop-e2e.test.ts` launches the real app (opt-in: `ALGOVAULT_E2E_DESKTOP=1`)

## Troubleshooting

| Symptom | Fix |
|---|---|
| “AlgoVault could not start its local service” | The dialog shows the service output. Usually Node < 22.13 (set `ALGOVAULT_NODE=/path/to/node`) or the UI is not built (`pnpm build`). |
| Window opens blank | Check the service log: `~/.local/share/algovault/service.log` (packaged launcher) or run `pnpm start` to see errors. |
| Electron binary missing | `node node_modules/electron/install.js` |
| `The SUID sandbox helper binary was found, but is not configured correctly` | You started Electron directly. Use `pnpm desktop` or the `algovault` command, which retry with `--no-sandbox`. |
| “sandbox: degraded” in the sidebar | Install bubblewrap: `sudo apt install bubblewrap` |
