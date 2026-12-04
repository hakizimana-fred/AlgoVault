# Local AI Mentor

A tutor that runs on a model **on your own computer** (Ollama is the first provider). Nothing is sent to a cloud service, there is no telemetry, and AlgoVault works exactly as before when the mentor is off or unavailable.

## Setup
1. Install Ollama (https://ollama.com/download) and start it (`ollama serve`).
2. Open **AI Mentor → Model settings**. The page shows which state you are in: runtime missing / stopped / unreachable, no models, selected model not installed, ready.
3. Pick an installed model, or press **Download…** on a suggestion (explicit confirmation; needs internet once, then it works offline). Suggestions are advisory and based on RAM/GPU memory.

The endpoint must be on this computer (`localhost`, `127.0.0.1`, `::1`). The browser never talks to Ollama: the AlgoVault service proxies it, so the page CSP is unchanged.

## What it does
| Where | Feature |
|---|---|
| Problem → **Mentor** tab (or **I'm stuck**) | Ask, Hints, Socratic, Debug, Complexity, DP, Visualize, Review |
| AI Mentor → Concept teacher | Topic teaching at beginner/intermediate/advanced/interview depth |
| AI Mentor / Complexity Lab → Complexity | Complexity explanation plus "check my own claim" |
| AI Mentor → Practice challenges | Generate a problem from your weaknesses/patterns |
| AI Mentor → History | Export (Markdown/JSON) or delete conversations |

**Hint ladder (7 levels):** nudge, direction, pattern, approach derivation, pseudocode, full explanation, implementation review. Locks are deterministic (`shared/ai.ts`, `decideHint`), the same rules the service enforces, and each lock says what unlocks it. In **Strict Learning Mode** (default on, pausable per problem, never punishing) help rises one rung at a time and asks for your own approach or an attempt first. Levels 5-6 always ask for confirmation. Asking for help is recorded as evidence, not as a penalty.

**Grounding.** The mentor is given the problem, your code and the *real* result of your latest local run (and whether the code has changed since). Untrusted text is wrapped in random-nonce delimiters. The model's claims of passing tests are flagged unless the local runner confirmed a full pass for the same code. Complexity claims are cross-checked against a static analyzer. Code suggestions in Review never replace your code; you can run them through the test runner from the comparison view.

**Visualizations.** The model only proposes a plan (closed schema). Data-structure plans are executed on AlgoVault's own teaching implementations and drawn from that; trace plans open the existing execution tracer on your code; DP plans open the DP lab. Invalid plans are rejected.

**Challenges.** The model's problem is accepted only if structure/constraints/ambiguity checks pass and **both** its reference solution and an independent brute force agree with every expected output when run in the sandbox. Failed generations are discarded (two attempts).

**Skill model.** The AI never assigns mastery. Deterministic evidence is added (assisted solves at reduced weight by hint level, transfer after assisted solves, verified challenge solves, matched complexity claims).

**Privacy.** Conversations are stored in the local SQLite DB (question/answer text only), included in backups/export, deletable individually or all at once.

## Verification and limits (please read)
- Backend and UI were tested against `tests/fake-ollama.ts`, a loopback server that speaks Ollama's real HTTP protocol (streaming, errors, cancel). **No real model was run here** (Ollama is not installed on the dev machine), so answer quality, speed, and small-model behaviour on hints/JSON generation are unmeasured.
- Static complexity analysis is heuristic and reports its assumptions/confidence; it is not a proof. Observed timing is not complexity (the Complexity Lab measures growth separately).
- Challenge validation proves internal consistency, not good wording or pedagogy.
- Only the Ollama provider exists. The `AiProvider` interface (`server/ai/provider.ts`) is where LM Studio / llama.cpp would plug in.
- No AI "skill update suggestions"; only the deterministic evidence above.
- Downloads go through Ollama and need internet. Model output is rendered as inert text (no HTML, links shown as text).
- Small local models can ignore instructions; the validator strips excess code and flags unsafe claims, but it cannot guarantee a correct hint.
