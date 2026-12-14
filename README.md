# AlgoVault

Offline-first coding practice for 200 curated LeetCode problems. Write TypeScript, JavaScript or Python in Monaco, run it against locally authored tests in an OS-level sandbox, use a built-in **console** for `console.log` debugging, track progress, take notes, and review with spaced repetition. No remote backend, no accounts, no CDN.

## Screenshots

**Coding workspace**: problem, Monaco editor and test results side by side; every panel is resizable. Results show real measured timings from the sandbox.

![Coding workspace running Two Sum](docs/screenshots/workspace.jpg)

**Dashboard**: every number is computed from your saved submissions (unique solves, independent vs. with hints, streak, weak topics, next recommended problem).

![Dashboard](docs/screenshots/dashboard.jpg)

**Problem library**: all 200 problems with filters for topic, difficulty, status, review state and bookmarks.

![Problem library](docs/screenshots/library.jpg)

> Screenshots were taken from the running app with a scratch database seeded by solving some problems; nothing is mocked.

- Install and operate: [docs/INSTALL.md](docs/INSTALL.md)
- Development log, test results, limitations, next steps: [docs/DEVLOG.md](docs/DEVLOG.md)

```
pnpm install && pnpm start      # http://127.0.0.1:4873
pnpm test                       # 250+ automated tests (engine, sandbox, API, catalog, UI)
pnpm validate:catalog           # 200 unique problems, topic quotas
pnpm gen:content                # regenerate the local test suites from the reference solutions
scripts/offline-check.sh        # whole-stack check inside a network namespace with no network
pnpm package                    # release/algovault-<version>-linux-x64.tar.gz
```

Layout: `src/` React UI · `server/` local service (API, SQLite, execution engine) · `server/exec/` compile + sandbox + harness · `catalog/` manifest and problem definitions · `shared/` types · `scripts/` tooling · `tests/`.

## Local AI mentor (optional)
A tutor that runs on a local Ollama model: seven-level hints with Strict Learning Mode, debugging, complexity, DP and concept mentors, validated visualizations and generated challenges. Fully offline once a model is downloaded; AlgoVault works without it. See [docs/AI_MENTOR.md](docs/AI_MENTOR.md).

## Desktop app

AlgoVault also runs as a native desktop window (Electron) around the same local service, sharing the same data as the web
version. `pnpm desktop` runs it from the repository; `pnpm package:desktop` builds a runnable folder, a tarball and a
`.deb`. Details, security notes and troubleshooting: [docs/DESKTOP.md](docs/DESKTOP.md).
