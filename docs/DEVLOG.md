# AlgoVault development log

Last updated: 2026-10-17 · Version 0.1.0

## Status in one paragraph
All 15 "definition of done" workflows work and were exercised against the real application and real processes (see *Verification*). One required item is **not** done: the **Tauri 2 desktop shell**. This machine has no Rust toolchain and no `webkit2gtk-4.1` development packages, and installing them needs `sudo`, which was not available. The application is therefore delivered as a local service plus UI (React/Vite/Tailwind/Monaco) that opens in an app-mode browser window, with an installable Ubuntu package and desktop entry. Nothing in the architecture depends on the shell: Tauri can wrap the same service (see *Next steps*).

## Architecture (as built)
| Component | Implementation |
|---|---|
| UI | React 19 + TypeScript (strict) + Vite 8 + Tailwind 4 + Monaco 0.57 (bundled locally, TS/JS workers included), hash router, resizable panels |
| Local service | one Node ≥22.13 process on `127.0.0.1:4873` (`server/`), no external dependencies at runtime except `typescript` |
| Database | SQLite via built-in `node:sqlite`, WAL, `synchronous=FULL`, versioned migrations (`server/db/migrations.ts`), data in `~/.local/share/algovault` |
| Execution | `server/exec/`: TypeScript compiled with the TS 6 compiler API (syntax errors block; type errors are shown as diagnostics and do not block), run in a fresh **bubblewrap** sandbox per request |
| Test harness | `server/exec/harness.cjs`: runs in the sandbox; per-test `vm` timeout; adapters for lists, cyclic lists, random-pointer lists, trees, graphs, node lookup, `isBadVersion`; comparators exact / unordered / unorderedDeep / float / custom checkers; design (class + ops) and codec (serialize/deserialize) problem kinds |
| Catalog | `catalog/problems.ts` (200 entries) + `catalog/src/*.ts` (definitions with reference solutions) → `catalog/generated/content.json` (tests) |

Why the TypeScript package is pinned to 6.x: TypeScript 7 is the native port and has no stable JS compiler API, which the compile/diagnostics step needs.

## Sandbox: what it does and does not guarantee
Per Run/Submit: `bwrap --unshare-all` (net, pid, ipc, uts, user), empty root with read-only `/usr`, the Node binary and the harness, tmpfs `/tmp`, cleared environment, `prlimit` (CPU, nofile, nproc, fsize=0, core=0), V8 heap limit, per-test timeout, total wall-clock kill of the whole process group, stdout cap. Compiled code is passed over stdin, so **no temporary files are created** (nothing to clean up).
A test deliberately escapes the `vm` layer to the host `process` object and shows that the OS layer still blocks it: no `/home`, no `/etc/passwd`, `/usr` read-only (`EROFS`), only a loopback interface, env contains only `PATH`/`PWD`.
Limits of this claim: it is practice-code isolation, not a multi-tenant hardened sandbox (no seccomp filter, no cgroup memory cap; the memory limit is the V8 heap limit, so native allocations are not capped). Result integrity is not adversarial: your code can forge its own pass lines. If `bwrap` is missing the engine falls back to `node --permission`, which is **degraded** (no network isolation); the UI says so.

## Verification performed (2026-10-17)
- `pnpm test`: **254 tests** passing in 5 files (engine/sandbox 15, API integration 23, scheduler/streak 7, catalog 204, UI 5). `tsc --noEmit` clean in strict mode.
- Catalog: `pnpm validate:catalog` → 200 unique IDs, valid URLs, exact topic quotas; every ID the brief required is present; the 5 additional Advanced problems are 41, 218, 329, 410, 140 (the brief's lists contained no duplicates, so nothing else needed replacing).
- Content: for all 200 problems the reference solution is ACCEPTED by its own generated suite through the real sandbox, the untouched starter is rejected, and the starter type-checks. Where I wrote expected values by hand (`out`), the reference was cross-checked against them; this caught about a dozen mistakes in my own test data (and none in the engine).
- Real UI in Chrome: opened Two Sum, typed a solution in Monaco, Ctrl+Shift+Enter → ACCEPTED 7/7 with measured per-test times; review scheduled; code restored after reload; all 12 page resources came from `127.0.0.1`.
- Crash recovery: `kill -9` of the running service, restart → draft, submissions and solved state intact; auto-backup taken on start. Corrupt-database recovery is covered by a test that damages `algovault.db`.
- Offline (`scripts/offline-check.sh`): the entire stack is run inside a new network namespace that has only loopback (external HTTPS verified unreachable); service starts, UI and all assets are served, sandbox active, Two Sum accepted, `kill -9` + restart recovers, export → wipe → restore round-trips. All passed.
- Packaging: tarball built (53 MB), installed to a scratch prefix, launcher start/status/stop and a 7/7 submission using the **bundled** Node verified.

## Known limitations (honest list)
1. **No Tauri shell** (see above). Not runnable as a native window; uses a browser app window.
2. **Metadata is `unverified` for all 200 entries.** IDs, titles, difficulties and slugs were written from memory and could not be cross-checked offline or by scraping. `scripts/verify-catalog.ts <index.json>` compares against an authorized index you supply. URL slugs for a few unusual titles were set by hand; premium flags (252, 253, 261, 269, 323) are from memory.
3. **Test suites are mine, not LeetCode's.** Each problem has 3–8 locally authored cases (several include 10⁴–10⁵-size stress cases) generated from my own reference solutions. A wrong reference would produce a wrong expectation. For unordered/custom comparators the hand-written values are not cross-checked (only exact comparators are). "ACCEPTED" means "passes these tests", and the UI says so. The reference solutions live in the repo under `catalog/src/` (they are not shown in the UI); avoid reading them if you want unspoiled practice.
4. **Problem text**: only short original summaries, hints and examples taken from the local tests. Official statements can be pasted in per problem and are stored locally.
5. Signature deviations: #278 receives `isBadVersion` as a second argument; #138/#133 starters include the `Node` class; #297 is two functions (`serialize`/`deserialize`) tested by round trip.
6. Execution time is the sum of in-sandbox `hrtime` per test. It excludes start-up and is not comparable to LeetCode's runtime. **Memory use is not measured**, only limited.
7. Time-on-problem counts only focused, recently-active time, reported in 15-second chunks; small amounts may be lost on a crash.
8. Linux only for execution isolation (bubblewrap). The sandbox boundary is isolated in `server/exec/sandbox.ts` so Windows/macOS back-ends can be added; the rest is portable Node. Package scripts are Ubuntu/x86-64 only.
9. UI: keyboard operable and labelled, but not audited with a screen reader; narrow-screen tabbed layout is implemented but only lightly checked; no `.deb`, only a tarball + per-user installer.
10. Languages: TypeScript and JavaScript only. `import`/`require` are unavailable in solutions by design.
11. Monaco ships every bundled language grammar (dist is 15 MB); harmless offline, could be trimmed.

## Phase log
1. **Foundation** — environment inspected (Node 22.19, pnpm 11, bwrap 0.9, userns OK; no Rust/webkit/sudo; 3 GB free disk). Project, strict TS, Vite, Tailwind, SQLite, service interface.
2. **Execution engine** — compile, sandbox, harness, adapters, comparators, limits; 15 engine tests incl. escape/containment.
3. **Workspace** — Monaco, 3 resizable panels, Run/Submit, diagnostics, results, autosave, history, notes.
4. **Catalog** — 200-problem manifest + validator; 200 verified local suites authored in 15 batches.
5. **Learning features** — submissions, notes, bookmarks, progress states (independent / hints), spaced-repetition scheduler (1/3/7/14 + ease, configurable), review mode with hidden solution and self-rating, dashboard computed from stored data, streak, weak topics, recommendation.
6. **Offline hardening** — CSP on served UI, no remote assets, verified in a loopback-only namespace; crash/corruption/restore tests.
7. **Packaging** — tarball with bundled Node, launcher, installer, desktop entry, docs.

Bugs found and fixed while verifying (selection): TypeScript 7 lacked the JS API (pinned 6); `alwaysStrict:false` rejected as deprecated; Monaco 0.57 moved the TS API and worker paths; my `.grid` CSS class collided with Tailwind's and broke every table (found in a screenshot); a stale server held the port and masked new content.

## Milestone 2 (2026-10-22): tracer, Detective, Coach
Implemented and verified (tests: 281 passing, strict `tsc` clean; UI exercised in Chrome against a scratch data dir):
- **Execution tracer** (`server/trace/`, harness trace mode, `shared/trace.ts`, `src/components/TracePanel.tsx`): the learner's TypeScript is rewritten as an AST transform (probes before each statement, function enter/return/exit), run in the same bubblewrap sandbox, and the recorded steps (variable snapshots incl. arrays, Map, Set, objects, call stack, return values) drive a step/back/play/speed/scrub viewer. Caps: 3000 events / 3 MB; truncation is shown. Marked "real execution trace". Infinite loops yield a partial trace.
- **Wrong Answer Detective** (`server/learn/detective.ts`): deterministic rules over test data, error text and the learner's AST; each finding has confidence certain/likely/possible and is revealed symptom -> hint -> detail. Infrastructure failures are labelled "not your code". Findings are stored per submission (`submission_findings`) for the future weakness analyzer.
- **Coach** (`shared/coach.ts`, `server/learn/store.ts`): 10 decomposition steps, 4 assistance levels that can only be raised one at a time (server-enforced, logged, marks later solves as hint-assisted), 15 general pattern guides (labelled as not problem-specific), authored guides for 10 problems (1, 3, 20, 56, 70, 104, 121, 200, 206, 704). Reference answers unlock only after the learner writes their own; no authored text -> the UI says so. No full solution is provided.
- Migration v3 (`coach_progress`, `submission_findings`, `learn_events`); included in export/restore.
Known limits: Detective line numbers from runtime errors are approximate when types span lines; typical-limit text in guides is from memory (labelled unverified); only array/Map/Set/linked-list/tree/2D-grid renderers exist, no graph/heap drawings yet.
Not started: Data Structure playground, Complexity Lab, pattern trainer, DP lab, spaced-repetition concept mastery, challenge generator/mutations, thinking recorder, Wizard Trials, Academy, optional local AI, Tauri shell (still blocked: no Rust/webkit/sudo).
Next: Complexity Lab + Data Structure playground, then skill model/weakness analyzer using `submission_findings`/`learn_events`.

## Milestone 3 (2026-10-22): Complexity Lab
- `shared/complexity.ts`, `server/learn/bench.ts`, `server/learn/complexity-exercises.ts`, `src/pages/Complexity.tsx`, `src/components/GrowthChart.tsx`; migration v4 (`complexity_runs`, `complexity_answers`, both in export/restore).
- **Learn**: O(1)…O(n!) table, auxiliary space, best/avg/worst, amortized, reading constraints, and why timings cannot prove a class.
- **Experiments** (7: Two Sum, search, sorting, contains-duplicate, Fibonacci, 2ⁿ/n!, push vs unshift): the learner must predict how each implementation reacts to doubling n *before* the run (server rejects a run without predictions); real code runs in the sandbox on seeded inputs (min of 3 repeats, in-sandbox hrtime); results as log-log/linear chart (colour + dash + marker, legend, direct labels, table view) and a prediction-vs-measured comparison. Optional: benchmark your own `solve` implementation.
- Growth is estimated from the largest sizes only: measurement showed ~0.3-0.4 ms fixed overhead that flattens whole-range fits (brute-force Two Sum fitted 1.3 over all sizes, ~1.9 over the largest four). UI says sub-millisecond points are noise.
- **Practice**: 14 snippet classification exercises (time, space, worst-case, amortized) with a required written explanation (stored, not auto-graded) and an authored explanation afterwards.
- Tests: 10 new (growth fit, content integrity, real sandbox measurements, timeouts reported as timeouts, API gating).
Limits: timings are machine-dependent; Complexity exercises are multiple-choice with self-compared reasoning.

## Milestone 4 (2026-10-22): Data Structure Playground
- `shared/ds.ts` (10 teaching implementations: array, hash map with chaining/resizing/collisions, linked list incl. reverse and Floyd cycle detection, stack, circular queue, BST with the three deletion cases, min/max heap, trie, graph BFS/DFS, DSU with union-by-rank and path compression toggles, segment tree). Every operation returns a step log of what it really did. `src/pages/DataStructures.tsx`: one generic lab (operation forms, live SVG/HTML state, "what just happened", history) with a view per structure, complexity table, a "how this lab simplifies reality" note and links to related catalog problems (only IDs verified to exist).
- Tests (`tests/ds.test.ts`, 21): seeded random operation sequences checked against reference models (Array, Map, Set, sorted order, prefix sums, naive labelling), heap/BST invariants, Floyd on every cycle position, DSU depth with/without optimisations. The tests found a real bug: `reverse()` on a cyclic list mutated pointers before noticing the cycle (fixed: check first).
- Limits: these are teaching implementations (documented per structure); no self-balancing tree; the structure labs are client-side only and are not persisted.

## Milestone 5 (2026-10-22): adaptive learner model, weakness analyzer, recommendations, diagnostic
- `server/learn/model.ts` (pure, no DB/AI): 11 skills; evidence from problem outcomes (independent 1.0, after failures 0.85/0.7, with hints 0.55, failing 0.1; one failed submit, compile errors and infrastructure errors are *not* evidence), spaced reviews, complexity exercises/predictions and the diagnostic; difficulty-weighted, 60-day half-life. States Unknown/Learning/Developing/Proficient/Mastered with thresholds as constants. Mastered needs weighted success >= 85%, enough evidence, >= 2 independent Medium/Hard solves AND a successful review; diagnostics alone cap at Developing; Proficient needs two separate pieces of evidence. Every skill reports confidence, reasons (naming the problems) and what would move it up.
- Weakness analyzer: "demonstrated" only with repeated recent evidence (>=3 failing/hint-reliant problems on a skill in 45 days; Detective categories recurring in >=3 failed runs across >=2 problems, 'possible' findings and infrastructure ignored; hint reliance with >=4 solves; >=3 "again" reviews; complexity exercises <50% first-try with >=4 attempted); fewer signals become "not enough evidence yet"; untried skills are never weaknesses.
- Recommendation engine: diagnostic (new learner) > due review > unfinished > remediation for a demonstrated weakness (e.g. repeated binary-search boundary failures -> Binary Search #704 before harder ones) > next problem for the lowest skill in the current stage, difficulty matched to the skill state. Each has a reason and evidence.
- Diagnostic: 17 authored questions in 4 stages (code questions verified by executing them in tests), "I don't know" option, result with start stage and per-question explanations; stored in `diagnostic_attempts` (migration v5, in export).
- UI: Diagnostic page; Dashboard now shows the recommendation with reasons, "Needs practice", Skills table (state/confidence/why/next) and strengths. The old accept-rate "Weak topics" table was replaced.
- Tests: model 24, diagnostic 3, learning API 4 (incl. full flow); suite total: 344 passing.
Limits: thresholds are my judgement, not calibrated on data; problem->skill mapping is by topic/pattern; remediation lists use verified catalog IDs only.

## Milestone 6 (2026-10-22): Pattern Recognition Trainer, Recursion & DP Lab
- **Pattern Trainer** (`shared/patterns.ts`, `server/learn/patterns.ts`, `src/pages/Patterns.tsx`; migration v6 `pattern_attempts`): 18 patterns, 25 original problem descriptions (not LeetCode statements; a test checks that no statement names its own technique), each with authored signals, brute force, inefficiency, explanation, and cost/space/effort/trade-off comparisons for six of them. Three modes with shrinking scaffolding: guided (5 options + clues), open (all 18 patterns, no clues), blind (no title, no options, free text). Every answer requires first describing the straightforward solution and then justifying the choice. Grading: primary or accepted alternative named, more than three names = guessing; blind answers are keyword-matched (shown to the learner, with a "my wording meant the same" override, stored as self-graded). Next item: unseen first (weakest pattern first), then misses, then stalest; the recommended mode only advances after >= 5 answers at >= 70%. Stats show a pattern only with >= 3 answers; repeated mix-ups (chose X for Y, >= 2x) are listed.
- **Recursion & DP Lab** (`shared/calltree.ts`, `shared/dp.ts`, `src/pages/RecursionLab.tsx`; migration v7 `dp_attempts`; `POST /api/trace-free`): (1) call tree built from the real sandboxed trace of your function - base cases, return values, repeated calls (fib(5): 15 calls, 9 repeated), live call stack, step/back/play/scrub, unwinding; (2) six DP problems (stairs, fewest coins, LCS, 0/1 knapsack, grid paths with an obstacle, edit distance): identify state/transition/base/order/answer, complete the recurrence, then fill the table with three help levels; wrong cells are marked, dependency/rule display never reveals values, reveals are counted; (3) memoization vs plain recursion on identical recurrences, counted from two traces, with the memo cache shown.
- Tests added: patterns 12, dp/calltree 10 (every table verified against independent brute force: BFS, subset/subsequence/path enumeration, unmemoised recursion; every cell re-derived from its dependencies), lab API 3. DP table completions count as light evidence for the dynamic-programming skill (guided 0.7, independent 1.0, with reveals 0.4, weight 0.5) and can never reach Mastered by themselves.
Limits: pattern keyword matching is approximate; DP tables are small fixed instances (values exist client-side since this is a local practice tool); the call tree draws up to 150 calls.

## Milestone 7 (2026-10-22): Algorithm Thinking Recorder and knowledge base
- Per-problem **Journal** tab (`src/components/JournalPanel.tsx`, `server/learn/journal.ts`): initial approach, alternatives, insights, mistakes, complexity (from Notes/Coach), failed attempts with the Detective's top symptom, help used (Coach level, Detective hints), the final accepted solution, and **side-by-side comparison of any two attempts** (`shared/diff.ts`, LCS line diff with collapsed context; randomised round-trip test).
- **Explain why it works**: free-text explanation, kept (all versions) in `explanations` (migration v8) and checked by `shared/explain.ts`. Authored checklists for the ten guided problems (1, 3, 20, 56, 70, 104, 121, 200, 206, 704); other problems get general checks plus "names the relevant technique". Missing ideas produce targeted review links. It is a keyword check and the UI says so. A solved problem now prompts for the explanation; explanations count as light evidence for the problem's primary skill (complete 1.0, incomplete 0.5).
- **Notes & knowledge base** page (`#/notes`): local search across notes, explanations and Coach answers (scored, snippet around the match; a title match alone only counts if every word matches), plus a list of problems you have written about.
- Tests: explain/diff 10, journal API 5 (story, compare, assessment, search, evidence, export). New tables in export/restore: explanations.

## Milestone 8 (2026-10-22): offline challenge generator and mutation testing
- **Templates** (`server/learn/challenges.ts`): 10 verified templates (sort, lower bound, find pair, max subarray, rotate, merge sorted, longest run, balanced brackets, range sums, 1/2/3-step ways). Each has a TypeScript reference, a seeded generator, edge cases and a stress case. Parameters: size, value range, distribution (random/sorted/reversed/duplicates/equal), edge cases on/off, stress on/off (all clamped server-side). Same template + seed + params -> identical tests. Expected values come from the reference; problems with several valid answers use property checkers added to the sandbox harness (`sortedPermutation`: ordered, same length, same multiset; `pairSum`: valid distinct indices). Clearly labelled "Generated challenge - not a LeetCode problem"; the reference is never sent to the client.
- **Mutation engine** (`server/learn/mutate.ts`): AST-derived bugs in 7 categories (loop boundary, comparison, off-by-one, initial value, missing guard/base case, state update, logic operator). A candidate is accepted only if it parses AND really fails a test in the sandbox (equivalent mutants are discarded; subtle bugs where some tests still pass are preferred). Deterministic per seed. Learner finds and fixes the bug; hint ladder (kind -> line -> exact change) is sequential, needs an attempt first; the bug is revealed after the fix.
- **Persistence/API** (migration v9: `challenge_attempts`, `challenge_state`, `challenge_drafts`; in export/restore): the code is saved before every run and restored when the same challenge is regenerated; infrastructure failures are not recorded as attempts. Solved challenges feed the learner model (bug fixes -> debugging; solves -> the template's skill; hints lower the value).
- **UI** (`src/pages/Challenges.tsx`): setup panel (only the parameters a template uses), statement, how answers are checked, examples, Monaco editor, results with the Detective.
- Tests: 21 property/e2e (determinism, preconditions over 25 seeds x 10 templates with random params, validators reject broken outputs, every template: reference accepted, starter rejected, a real bug injected and its failure verified in the sandbox, reproducible mutants) + 5 API.
Limits: only TypeScript; templates are small (one function); bug categories are syntactic.

## Next steps
1. **Tauri 2 shell**: `sudo apt install libwebkit2gtk-4.1-dev build-essential libssl-dev librsvg2-dev`, install Rust via rustup, `pnpm add -D @tauri-apps/cli`, add `src-tauri` that launches the bundled Node service as a sidecar and loads `http://127.0.0.1:4873` (CSP already allows only self). Needs ~3 GB of free disk; this machine has little.
2. Verify the catalog against an authorized index; flip entries to `verified`.
3. Optional: seccomp filter / cgroup memory cap for the sandbox; measure peak memory.
4. `.deb` packaging, Windows/macOS sandbox back-ends.
5. Per-problem solution comparison view, tags/custom problem lists, CSV export of stats.
