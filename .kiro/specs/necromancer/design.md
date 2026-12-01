# Design: Necromancer

## Overview
Necromancer has three parts: a Next.js web app, a Node worker that orchestrates rituals, and Docker containers that isolate untrusted code. The model that writes patches is reached through a `ModelEngine` adapter. The default engine is Kiro CLI in headless mode.

```
Browser ──HTTPS──> web (Next.js, Vercel)
                      │  POST /api/rituals, GET /api/rituals/:id/events (SSE proxy)
                      ▼
                   worker (Node 24, VPS with Docker)
                      │ orchestrates
        ┌─────────────┼───────────────┬─────────────────┐
        ▼             ▼               ▼                 ▼
   install box     test box        agent box         verify box
  (network, no   (--network none, (network, KIRO_API_  (--network none)
   scripts)       CPU/mem/time)    KEY, NO shell tool)
```

## Key decision: separate the model from untrusted code
Kiro CLI needs internet to reach Kiro's servers. Target-repo code must not have internet or secrets. These two needs conflict inside one container, so they are split:

| Box | Network | Secrets | Runs untrusted code | Purpose |
|---|---|---|---|---|
| install | yes | none | no (`npm ci --ignore-scripts`) | fetch dependencies |
| test | none | none | yes | run tests, audit parsing, API extraction |
| agent | yes | `KIRO_API_KEY` | no (file read/write tools only, no `run_command`) | Kiro edits files |
| verify | none | none | yes | differential property tests |

The orchestrator drives the loop: run tests in the test box, feed failure output to the agent box, Kiro edits files, repeat. Kiro never executes repo code, and repo code never sees the key.

Trade-off: Kiro cannot run tests itself, so it gets one failure report per iteration instead of iterating freely. This is slower per fix but safer and makes each step measurable.

## Components

### web (`/web`)
- Next.js (App Router), TypeScript, Tailwind.
- Pages: `/` (URL input, sample repos), `/ritual/[id]` (live ritual, report).
- Components: `Tombstone`, `RitualLog`, `VitalityGauge`, `VerificationPanel`, `ReportView`.
- Calls worker through server-side route handlers that attach a shared secret, so the browser never sees worker credentials.

### worker (`/worker`)
- `server.ts`: HTTP API and SSE stream. In-memory ritual store (single instance, max 2 concurrent rituals).
- `orchestrator.ts`: state machine `queued → autopsy → ritual → verification → report → done | failed`.
- `sandbox/docker.ts`: wraps `docker run` with limits (`--memory 2g --cpus 1 --pids-limit 256 --read-only` where possible, `--cap-drop ALL`, `--security-opt no-new-privileges`, timeouts).
- `autopsy.ts`, `vitality.ts`, `ritual.ts`, `verification.ts`, `report.ts`.
- `engine/`: `ModelEngine` interface, `KiroCliEngine` (default), `OpenAiCompatEngine` (fallback).

### shared (`/shared`)
Types for ritual events, scores, reports. Used by web and worker.

## Interfaces

```ts
interface ModelEngine {
  // Edits files in `workdir` to fix the failure. It cannot run commands.
  // The orchestrator learns what changed from `git status`, never from the engine's own claim.
  fix(input: { workdir: string; prompt: string; budgetSecs: number }): Promise<{ summary: string; timedOut: boolean; exitCode: number | null }>;
}

type RitualEvent =
  | { type: 'phase'; phase: Phase }
  | { type: 'log'; level: 'info'|'warn'|'error'; message: string }
  | { type: 'score'; when: 'before'|'after'; value: VitalityScore }
  | { type: 'iteration'; n: number; testsPassed: number; testsFailed: number }
  | { type: 'verification'; result: VerificationResult }
  | { type: 'done'; reportMarkdown: string; safe: boolean }
  | { type: 'error'; message: string };
```

## Vitality score (0 to 100)
| Part | Max | Rule |
|---|---|---|
| Tests | 40 | `40 * passed / total`; 0 if install or run fails |
| Vulnerabilities | 20 | `max(0, 20 - (8*critical + 4*high + 2*moderate + 1*low))` |
| Outdated deps | 15 | `15 * (1 - outdated / totalDeps)` |
| Node 24 compatible | 15 | 15 if install and tests execute on Node 24, else 0 |
| Freshness | 10 | 10 if last commit under 180 days, linear to 0 at 1095 days |

Freshness cannot be improved by the ritual, so the maximum achievable after revival for an old repo is 90. The tombstone turns into a living card at 70. All inputs come from measured command output, never from model text.

## Ritual loop
1. Clone into a temp dir (shallow, size check).
2. Autopsy: install box, then test box for tests and `npm audit --json`, `npm outdated --json`.
3. Deterministic fixes first: update dependencies (`npm update`, then targeted major bumps), rerun tests.
4. For remaining failures, up to 8 iterations or 10 minutes: build a failure report, call `engine.fix`, reject the patch if any test file changed, reinstall if `package.json` changed, rerun tests.
5. Keep the best-scoring state. If an iteration lowers the score, revert it.

## Verification
Goal: show that the revived package behaves like the original, or say clearly that it does not or that we cannot tell.

1. The original tree is extracted from the commit before the ritual (`git archive`) and its runtime dependencies are installed.
2. A harness (`verification/harness.cjs`) runs inside containers with no network and a read-only copy of the package. It loads the entry point and lists exports with kind (function, class, object, value) and arity.
3. Export diff (pure function): removed, added, changed arity, changed kind.
4. Differential property tests, for every exported plain function with arity 0 to 3 (classes and wider functions are skipped and listed, at most 40 functions):
   - Inputs come from fast-check with a fixed seed: primitives, `NaN`, `-0`, `Infinity`, `undefined`, arrays and plain objects up to two levels deep, plus a few hand-picked first arguments. About 112 argument lists per function.
   - Every function runs in its own worker thread with a timeout, so a hang, a crash or `process.exit()` in package code cannot stop the harness. Each input runs twice, and functions whose two runs differ are skipped as non-deterministic.
   - Results are turned into canonical text. Errors compare by class and message, because input validation shows up as an error message.
5. Baseline runtime. Old libraries often use APIs that newer Node removed, so the original may be broken on Node 24. We run the original on Node 24, 22 and 16 in that order and pick the first one where it works. A call counts as "broken in baseline" when the original throws "is not a function" style errors and the revived code does not throw.
6. Both versions are compared on the same runtime. If the baseline is Node 22, the revived code also runs on Node 22. Built-in error messages differ between Node versions, so mixing runtimes would blame the code for the runtime. If the revived code does not load there, it is compared on Node 24 and the report says so.
7. Verdict (pure function):
   - `unsafe`: a removed export, an export that changed type, any differing result, or a revived package that does not load.
   - `inconclusive`: no baseline loads on any runtime, or no call could be compared.
   - `verified`: at least one call compared, nothing differs. Calls that could not be checked are counted and reported.
8. The result keeps the seed, the fast-check input count, the baseline runtime, and the first 20 differences with input, before and after, so a run can be reproduced.

Known limits: only exported functions with up to 3 arguments are called, inputs are primitives, arrays and plain objects, and stateful or class-based APIs are not exercised.

## Correction loop
`verifyAndCorrect` wraps verification. When the verdict is `unsafe` it builds a prompt from the evidence (`buildCorrectionPrompt`: function, input, what the original gave, what the revived code gives, removed exports) and calls the engine again, up to 2 rounds.
After each round:
1. The patch guard checks the changed files. Test files or paths outside the repo reject the round.
2. The tests run again. A round that fails to install, fails more tests, or lowers the score is discarded.
3. Verification runs again with the same seed, so the inputs are identical. The round is kept only when the verdict becomes `verified`, or the number of problems drops while the verdict stays `unsafe`.
4. Otherwise the repo is reset to the commit before the round, and dependencies are reinstalled if `package.json` changed.
The original code is extracted and installed once per workspace and reused. The last `verification` event always describes the kept state.

## Rule-based repair (no model)
Before the model is asked for anything, the ritual runs a deterministic rewrite of Node.js APIs that newer versions removed or deprecated (`worker/src/codemod/`). It parses each source file with acorn, replaces only the exact calls it understands, and leaves a file alone when it is unsure. It never runs repo code.

| Old | New |
| --- | --- |
| `util.isString`, `isNumber`, `isBoolean`, `isSymbol`, `isFunction`, `isUndefined`, `isNull`, `isNullOrUndefined`, `isObject`, `isPrimitive`, `isError` | The equivalent inline check. |
| `util.isRegExp`, `util.isDate` | `require('util').types.isRegExp` and `isDate`. |
| `util.isBuffer` | `Buffer.isBuffer`. |
| `fs.F_OK`, `R_OK`, `W_OK`, `X_OK` | `fs.constants.*`. These are deprecated in Node 24 (warning DEP0176) and `undefined` in Node 25. |

The list comes from comparing the own property names of the core modules on Node 16, 22 and 24. APIs that cannot be rewritten mechanically (`crypto.createCipher`, `util.log`, `tls.createSecurePair`, `timers.enroll`, `process.assert`) are listed in the skill and left to the model or a person.

Safeguards: only names that really are the core module are rewritten (not a parameter, not a reassigned name, not `require('./util')`); precedence is kept with parentheses; arguments with side effects are not duplicated; test files, `node_modules`, `.git` and symlinks are not touched; output must parse and a second run must change nothing. The rule for each helper is checked against real Node 22 on 46 values per helper. The step is kept when the tests and the score are not worse, and the differential verification then compares the whole package with the original.

Run with `NO_MODEL=1` the ritual uses only this step and the dependency steps. The same code is shipped as the Agent Skill `.kiro/skills/modernize-node-apis` with a bundled single-file script (`npm run skill:build`) that any agent can run with plain `node`.

## Agent skill (any LLM, no key)
`.kiro/skills/necromancer` packages the ritual for any agent that can run shell commands. The agent plays the model. A single-file script (`scripts/necromancer.mjs`, built with esbuild) does everything that can be measured, by running the same code as the worker:

| Command | What it does | Reused from the worker |
| --- | --- | --- |
| `autopsy` | Installs without scripts, runs the tests, `npm audit`, `npm outdated`, computes the vitality score, prints what failed. | `measureRepo`, `computeVitality` |
| `modernize` | Rule-based rewrite of removed Node APIs. | `applyCodemod` |
| `verify --base <ref>` | Extracts the original from git, runs original and revived package on seeded generated inputs, on the newest Node where the original works. Exit 0 verified, 1 unsafe, 3 inconclusive. | `runVerification` |
| `report` | Builds the Resurrection Report from saved results. | `buildReport` |

The only new runtime piece is `LocalRunner`, which implements the same `SandboxRunner` interface as the Docker runner but runs on the host. It maps the pipeline's `/work` and mount paths to real folders in one pass, takes older Node versions from `npx node@<major>`, and stops a command together with everything it started when the time runs out. It has no isolation, which the skill says before it starts. The web app remains the sandboxed way to revive code that is not trusted.

Tests: argument and usage errors, a rebuild-and-compare check that the committed bundles match the source, the `SKILL.md` format, and a real-process run (`RUN_LOCAL_E2E=1`) that revives the fixture, catches a quiet behavior change by exit code, and builds the report.

## Model engines
The ritual and the correction loop talk to a `ModelEngine`. Exactly one is configured through environment variables:

| Engine | Configure with | Where it runs | Notes |
| --- | --- | --- | --- |
| `NoModelEngine` | `NO_MODEL=1` | Nowhere | No key at all. Only the rule-based steps run, and verification is reported without correction rounds. |
| `KiroCliContainerEngine` | `KIRO_API_KEY` | Agent container with network | Needs a paid Kiro plan for the API key. File tools only. |
| `OpenAiCompatEngine` | `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | Worker process | Any OpenAI-compatible endpoint, for example a local FreeLLMAPI router. A plain `http://` URL is accepted only for localhost. |
| `KiroCliHostEngine` | `ALLOW_HOST_ENGINE=1` | Host, your own `kiro-cli login` | Development only. Its file tools can leave the repo folder. |

`OpenAiCompatEngine` gives the model five tools: `list_files`, `read_file`, `grep` (literal text), `replace_in_file` and `write_file`. They run in the worker process, are confined to the repo folder (no absolute paths, no `..`, no `.git` or `node_modules`, symlinks must resolve inside the repo, no writes through symlinks), refuse test files and lockfiles, and never run code. The API key is held by the worker and is not reachable from the tools. A step limit, a time budget and a per-request timeout bound every fix, and request errors come back as a failed fix instead of an exception.

FreeLLMAPI (`~/kiro/freellmapi`, built from a pinned commit) is a local router over the free tiers of many providers. It listens on 127.0.0.1 only. Its own documentation says it is for personal use and not production, to keep one account per provider, and not to share it with other people. The worker is its only client and has its own rate limit. Free models are weaker and less steady than the Kiro engine, so sample repositories must be tested in advance and their results cached for the demo.

## Worker API
Node `http` server, no framework. Every route except `/health` needs the header `x-worker-secret` (compared in constant time). The web app sends `x-client-id` (a hash of the visitor's address) for rate limiting.

| Route | Purpose |
| --- | --- |
| `GET /health` | Liveness, no auth. |
| `POST /rituals` `{ "url": "https://github.com/owner/repo" }` | Validates the URL, then answers `202 { id }` and runs the pipeline in the background. `400` bad input, `413` body over 4 KB, `429` rate limit (3 per hour per client), `503` worker full (2 at a time). |
| `GET /rituals/:id` | Status snapshot. |
| `GET /rituals/:id/events` | Server-sent events. Replays from the start or after `Last-Event-ID`, then streams live, and closes after `done` or `error`. |
| `GET /rituals/:id/patch` | `resurrection.patch`, `409` until ready. |
| `GET /rituals/:id/report` | Resurrection Report (markdown), `409` until ready. |

Rituals are kept in memory for one hour. Events pass through a redactor that removes the configured secrets and token-shaped strings. The store saves the patch and report before it announces `done`. Configuration comes from environment variables and the worker refuses to start without a strong `WORKER_SECRET` and either `KIRO_API_KEY` or the explicit dev flag `ALLOW_HOST_ENGINE=1`.

Pipeline (`runPipeline`): autopsy, ritual, verification with corrections, report. Failures end in one `error` event with a generic message for unexpected errors. The workspace is deleted on every path. A lockfile that the autopsy created for a repo that had none is left out of the patch.

## Web app
Next.js 16 (App Router, Cache Components). The browser only talks to the web app. Route handlers under `app/api/rituals` call the worker with the shared secret, which is read on the server and has no `NEXT_PUBLIC_` prefix. They validate the ritual id (24 hex characters) before any request, accept only `{ url }` or `{ sample }` on start, return only the fields the page needs, replace worker errors that a visitor cannot act on with a generic message, and hash the first `x-forwarded-for` address into the anonymous client id used for rate limiting. The event route streams the worker's SSE response through and passes `Last-Event-ID` on.

Pages: `/` (static: address form, "Try the sample", how it works, limits) and `/ritual/[id]` (the id is read inside `<Suspense>`). `RitualView` follows a ritual through `EventSource` and a pure reducer that ignores events it has applied already, so a reload or a reconnect replays safely. The tombstone rises to a living card when the worker's `done` event says `revived`, which is measured: dependencies install and every test passes. The vitality score is shown beside it. Verification, the live log (a `role="log"` region), the report (markdown rendered without raw HTML) and the patch download complete the page.

Theme: Halloween, for Kiroween. Pumpkin orange for action and progress, slime green for success, witch purple for surfaces and focus, candle yellow for warnings. A fixed background layer holds a moon, cobwebs, bats and ghosts, all drawn as inline SVG with no image files and no web fonts. The gravestone cracks glow while a library is revived, and when every test passes it becomes a living card with a lit jack-o'-lantern.

Accessibility: AA contrast is tested from the palette (`lib/palette.test.ts`), and was measured again on the rendered pages: the text is hidden, the page is screenshotted, and every text box is checked against its worst background pixel. That measurement is what set the strength of the cobwebs and the moon. Focus rings are 3:1, all motion stops under `prefers-reduced-motion` (checked in a real browser: animations are `none` and the bats are hidden), every picture has a text equivalent, and status is never shown by color alone.

## Resurrection Report
Markdown with: before/after score table, changes by category, test results, verification result with evidence, remaining problems. Also a `git diff` patch bundle. Optional fork push uses the user's GitHub token with `public_repo` scope; the original repo is never written to.

## Security
- Rate limit: 3 rituals per hour per IP (worker side, in memory).
- Worker accepts requests only with a shared secret from the web app.
- `KIRO_API_KEY` exists only in the worker environment and the agent box.
- Temp dirs and containers are removed in a `finally` block.
- Clone size cap 200 MB; reject repos without `package.json` and a test script.

## Hosting
- web: Vercel.
- worker: a small VPS with Docker installed (for example EC2 or Hetzner). Fly.io is not used because its machines do not provide a Docker daemon without extra setup.
- Judging runs until early February 2027, so the worker must stay up until then.
- Railway does not provide Docker daemon access to services, so the worker cannot run on Railway. Railway is fine for the web app. The worker runs behind a `SandboxRunner` interface: `DockerRunner` for local and VPS, and any hosted sandbox provider can replace it later without touching the orchestrator.

## Testing approach
Vitality scoring, patch guard (rejects test file edits) and export diff are pure functions with property-based tests (fast-check). Orchestrator is tested against a fixture repo with a known bug.

## Open risks
- Kiro API key may not be available on the hackathon plan. Mitigation: `OpenAiCompatEngine`.
- Docker image build time and cold start. Mitigation: prebuilt images.
- Sample repos must be pre-vetted so the demo does not fail live.
