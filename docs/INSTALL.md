# AlgoVault: install, operate, back up

AlgoVault is an offline coding-practice environment. Everything runs on your computer: the UI, the SQLite database, the TypeScript compiler and the code-execution sandbox. It makes no network requests.

## Requirements (Ubuntu 22.04 / 24.04, x86-64)
- `bubblewrap` for the code sandbox: `sudo apt install bubblewrap` (already present on Ubuntu desktop installs; check with `bwrap --version`).
  Without it AlgoVault falls back to `node --permission`, which has **no network isolation**. The sidebar and Settings show a warning when degraded.
- A browser for the UI window (Chrome/Chromium open in `--app` mode; otherwise your default browser).
- Node.js is **bundled** in the release tarball; nothing else to install.

## Install from the release tarball
```
tar xzf algovault-0.1.0-linux-x64.tar.gz
cd algovault-0.1.0-linux-x64
./install.sh            # per-user, no sudo: ~/.local/share/algovault-app, ~/.local/bin/algovault, desktop entry
algovault               # starts the service if needed and opens the window
```
Uninstall with `./install.sh --uninstall` (your data is kept).

## Run from source
```
pnpm install
pnpm start              # builds the UI and serves everything on http://127.0.0.1:4873
pnpm dev                # API + Vite dev server (UI on http://127.0.0.1:5173)
```

## Managing the execution service
The service is one Node process listening on **127.0.0.1:4873 only** (never on a public interface). It rejects requests with a foreign `Host`/`Origin` header and any state-changing request without the `X-AlgoVault` header, which blocks other web pages from driving it.

| Command | What it does |
|---|---|
| `algovault` | start in background if needed, open the window |
| `algovault status` | running or not |
| `algovault stop` | stop the background service |
| `algovault serve` | run in the foreground (useful for debugging) |
| `algovault logs` | print `service.log` |

Environment: `ALGOVAULT_PORT` (default 4873), `ALGOVAULT_DATA_DIR`, `ALGOVAULT_ISOLATION=node-permission` (force the degraded fallback; for testing only).

Each Run/Submit launches a fresh sandboxed process: bubblewrap with no network, an empty root filesystem (only a read-only `/usr`, the Node binary and the harness), private PID/IPC/UTS namespaces, a minimal environment, `prlimit` CPU/file/process limits, a V8 heap limit, a per-test `vm` timeout, an overall wall-clock kill, and an output cap. Time, memory and output limits are configurable in Settings.
Security note: this is real OS-level isolation, but it is not a hardened multi-tenant sandbox. It is designed for running **your own** practice code.

## Where data lives
`~/.local/share/algovault/` (or `$XDG_DATA_HOME/algovault`)
- `algovault.db` (+ `-wal`, `-shm`): SQLite database in WAL mode
- `backups/`: automatic and manual snapshots (`algovault-YYYYMMDD-HHMMSS-<label>.db`)
- `service.pid`, `service.log` (launcher only)

## Backup, export, restore, recovery
- **Autosave**: the editor saves a draft 0.5 s after you stop typing, on blur, on window close, and before every Run/Submit. Drafts are in SQLite; SQLite runs with `synchronous=FULL`, so an acknowledged save survives a crash or power loss.
- **Automatic backups**: at start-up, if the last one is older than the configured interval (default 24 h) and you have any work, a consistent snapshot is written to `backups/` (the newest 14 are kept). A snapshot is also taken before a schema migration and before every restore.
- **Back up now / Export**: Settings → Backups. *Export all data* downloads one JSON file (drafts, submissions, notes, bookmarks, reviews, settings). *Export solutions* downloads your best submission per problem as Markdown.
- **Restore**: Settings → *Restore from export…*. The file is validated, a safety backup of the current data is taken, then all user data is replaced in one transaction (all-or-nothing).
- **Manual restore from a snapshot**: stop the service, copy a file from `backups/` over `algovault.db` (delete `algovault.db-wal` and `-shm`), start again.
- **Corruption**: on start-up `PRAGMA integrity_check` runs. If it fails, the damaged file is kept as `algovault.db.corrupt-<time>`, the newest valid backup is restored, and a notice banner appears in the UI.

## Console
Everything your code writes with `console.log/info/warn/error/table/dir` appears in the **Console** dock under the editor after each Run/Submit, grouped by test case (warnings in amber, errors in red). Toggle with `Ctrl+\``, drag the divider to resize, **Clear** to empty it. Output is capped per test (Settings → Output limit) and runs in the sandbox, so it never touches the UI process.

## Importing problem statements
The catalog ships short, independently written summaries and locally written test cases, not LeetCode's statements. On a problem's page use *Import statement* to paste text you are entitled to keep; it is stored locally only.

## Known limitations
See `docs/DEVLOG.md`.
