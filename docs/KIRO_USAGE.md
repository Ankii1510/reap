# How Kiro was used

This is written for the judges of Kiroween 2026. It says what was used, what it changed, and what was not used or not checked.

## At a glance: what we used and how much
Counted from the repository on 3 December 2026.
| Kiro feature | Used? | How much, and what is not checked |
| --- | --- | --- |
| Kiro IDE (agent chat, autopilot) | Yes, for most of the work | Scan, Revive, Verify, the web app, four skills, the MCP server, hooks, specs, steering and the docs. |
| Kiro CLI | Partly | Install target for the skills (we ran `npx skills add ... --agent kiro-cli`). Verify has a Kiro CLI engine that was **never run end to end** (no paid key). Crew runs on `kiro-cli` 3.7.0. |
| Kiro Web | No | |
| Kiro Crew | Yes, for one part | Reap Watch (`reap-watch/`): 2 spec files, about 19 minutes, about 27 credits, 57 tests. Not the rest of Reap. |
| Custom agents | One, in the Crew app | `reap-watch-triage`, read-only tools. None in the IDE. Run once, by hand. |
| Agent hooks | 3 | `PreToolUse`, `PostFileSave`, `PostTaskExec`. Their commands were run by hand. We did not watch them fire in the IDE. |
| Specs | 2 | `necromancer` (32 tasks, 26 done) and `reap-kiro-tools` (9 of 9 done, written before the code). The web app has no spec. |
| Steering | 3 files | `product.md` and `tech.md` always, `reap.md` for files under `web/src/analyzer/`. |
| MCP | 1 server, 3 tools | `reap_scan`, `reap_revive`, `reap_checklist`. Tested with the MCP SDK client over stdio. Connecting it inside the IDE was not checked. |
| Property-based tests | 19 test files, 47 `fast-check` properties | Found a real bug in the diff generator. Two other real bugs came from real libraries and the TypeScript compiler, not from properties (see below). |
| Skills and power | 4 skills, 1 plugin | `reap`, `reap-verify`, `modernize-node-apis`, `reap-watch`. The plugin follows the Agent Plugins format. Importing it in the IDE was not tried. No third-party powers were used. |
## What was built with which Kiro
- **Kiro IDE (agent chat, autopilot).** Almost all code, tests and docs in this repository were written in the Kiro IDE by working with its agent: the monorepo, the sandbox and verification engine, the web app, the analyzer, the skills, the MCP server and the hooks.
- **Kiro CLI.** The Verify worker has an engine that runs Kiro CLI in headless mode inside a container (`worker/src/engine/kiroCli.ts`). It needs a paid Kiro API key, which the builder did not have, so that engine has **not been run end to end**. The demo uses the rule-based engine (`NO_MODEL=1`), which needs no key.
- **Kiro Crew:** used for one part, **Reap Watch** (`reap-watch/`), described in its own section below. Reap itself (Scan, Revive, Verify, the web app, the skills for them) was **not** built with Crew. Differences that we saw, from using both: the IDE is a conversation where you watch and steer; Crew was given a spec file and left to work alone, and it came back with a progress file, commits and a report of what it did not check.
- **Not used:** Kiro Web.
- **Kiro CLI as an install target:** the skills install into Kiro CLI's skills folder with `npx skills add Ankii1510/reap --skill reap --agent kiro-cli -y`. We ran that command and the files arrived. We did not run the skills inside Kiro CLI afterwards.
## Custom agents
- **In the IDE: none.** There is no `.kiro/agents/` folder in this repository. The IDE agent is the default one, steered by the steering files, hooks and skills below. The Verify worker has its own "engine" ladder (rules first, then a model through Kiro CLI for what the rules cannot do), but that is part of the product, and its Kiro CLI engine was never run end to end.
- **In Kiro Crew: one.** `reap-watch/crew-app/reap-watch/agents/reap-watch-triage.json`, written by Crew. It reads the latest digest and names the one thing to fix first. It has only read tools (`fs_read`, `grep`, `glob`) and no shell, and its prompt forbids running fixes, editing repositories and calling a repository clean. We triggered it once by hand, through its cron job, on a digest of two repositories: it named `moment@2.22.2` in `simple-node-logger`, which is in the scan data. One run is not a measure of how it behaves.

- **Kiro power:** a power in the Agent Plugins format ships in `plugins/reap/` (see below). Importing it into the IDE has **not been tried**.

## Specs
- `.kiro/specs/necromancer/` (the project's first codename, now the Verify engine): `requirements.md` (user stories with EARS-style acceptance criteria, R1 to R7), `design.md` and `tasks.md` (32 tasks, 26 done at the time of writing). Every task cites the requirement it serves. The core pure functions (vitality score, patch guard, export diff) were written from these criteria first.
- `.kiro/specs/reap-kiro-tools/`: requirements, design and tasks for the Reap CLI, skill, MCP server and hooks. **This one was written before the code.**
- **Reap's web app has no spec.** It was built in conversation, with tests, from a written idea. We did not write a spec after the fact and call it spec-driven.

**Spec against vibe, as it went:** writing `reap-kiro-tools/requirements.md` first is the reason some tests exist at all. R3.2 ("never write outside the given folder") and R5.2 ("errors are tool results, not crashes") became the hostile-path, symbolic-link and bad-input tests before any handler existed. The conversation-built Reap web app got its equivalent checks only after a bug showed up (it flagged 26 live files of this very repository as unused, because it did not understand monorepos). The spec-first code has not shown a bug of that kind so far.

## Steering
- `.kiro/steering/product.md` and `tech.md` are always included. They fixed the vocabulary (autopsy, ritual, verification), the scope rules ("every claim in the report comes from a measured command result") and the engineering rules (all Docker calls go through one module, arguments as arrays, secrets only from the environment, spooky styling must keep WCAG AA contrast).
- What worked best: the contrast rule. It turned into `web/lib/palette.ts` plus a test that checks every text and control color pair, and a pixel-level scan of the rendered pages. The Halloween theme was changed several times without breaking readability, because the test failed first.
- `.kiro/steering/reap.md` is included only when a file under `web/src/analyzer/` is read. It holds the analyzer's rules (pure functions, no code execution, how to label estimates).

## Hooks (`.kiro/hooks/`)
1. `reap-revive-check-on-save`: after a `.js`, `.cjs` or `.mjs` file is saved, prints whether it uses a removed Node.js API. Reads only.
2. `reap-summary-after-task`: after each spec task, prints how many unused files, oversized files and old comments the project has.
3. `never-edit-tests-when-reviving`: before a write, reminds the agent that a revival must not change test files. This is Verify's central rule, as a guard.

Hooks start on the next Kiro session. The two command hooks' commands were run by hand and work. We did not watch the hooks fire inside the IDE.

## MCP (`.kiro/settings/mcp.json`)
The `reap` server (`reap/src/mcp.ts`) gives the agent three tools: `reap_scan`, `reap_revive`, `reap_checklist`. Read-only tools are auto-approved. `reap_revive` is a dry run unless `apply: true`.
With it, the agent can look at the dead weight of the project it is working on and ask for a patch while it works, without leaving the chat. It was tested with the MCP SDK's client over in-memory and over a real stdio connection (the exact command from the config). Connecting it inside the Kiro IDE is a matter of opening this repository as the workspace.

## Skills (`.kiro/skills/`)
`reap` (Scan and Revive), `reap-verify` (Verify), `modernize-node-apis` (Revive only) and `reap-watch` (Watch, see the Crew section): portable Agent Skills. Each ships a bundled script that needs only Node.js, a `SKILL.md` that tells the agent what to measure and what never to do, and a test that fails when the bundled script is older than its source. The skills let any agent with its own model do the work, so no key is needed for the demo.

## Power and plugin (`plugins/reap/`)
Kiro's docs describe powers in the open Agent Plugins format: a `plugin.json` manifest with activation keywords, an `mcp.json`, skills, and Kiro-only notes and steering in `dev.kiro/`. `plugins/reap/` follows it, and also carries a Claude Code manifest, so one folder serves both. A script (`npm run skill:build`) generates it from the skills and bundles the MCP server into one file, and tests fail when the folder is out of date, when a manifest is missing a field, or when the bundled server does not start from a copy outside the repository.
**Not checked:** importing it in the Kiro IDE, and installing it in Claude Code. Hosts differ in whether they fill in `${PLUGIN_ROOT}` inside `mcp.json`, so the README gives a manual MCP config as a fallback.

## Property-based testing (fast-check)
Used for properties that unit tests tend to miss:
- Vitality score: bounded 0 to 100 and monotonic in passed tests.
- Patch guard: any patch that touches a test file is rejected.
- Import extraction: every generated `import`, `export from`, `require` and `import()` is found, and none inside comments or strings.
- Unused-file detection: a file is flagged exactly when no entry reaches it; adding an import never adds a flag; cycles end.
- Shell quoting: for random strings, the quoted text read back by a real `sh` equals the input.
- Unified diff: for random pairs of texts (including no final line break and empty files) the diff is accepted by the real `git apply` and gives exactly the new text. **This found a real bug:** a counterexample, `"c"` to `"c\na"`, showed that a line gaining a line break was written as unchanged. It is fixed, and the property now runs 200 cases.
- The codemod is also compared with real Node 22 and Node 24 in containers (`RUN_DOCKER_TESTS=1`), for plain JavaScript and for TypeScript and ES modules (Node 22 strips the types and runs the original and the revived file on the same set of about 45 values).
- A real abandoned library found a bug that the tests did not. Running Verify on simple-node-logger ended with "probe produced no result". The cause: the harness called `process.exit()` right after writing its result, and on a pipe a long result is cut at 64 KB. Short results (every earlier test) never showed it. The fix writes first and exits in the callback, and long values are shortened with a hash. A regression test makes the old harness fail with the same message and the new one pass.
- TypeScript: the real TypeScript compiler checks the revived code. That check **found a real problem**: `util.isError(e)` is a type guard, and the first TypeScript rewrite (a plain boolean) made `e.message` stop compiling. The fix is a call with a type predicate. A run over about 4,600 files of real TypeScript projects (zustand, got, zod, trpc, nest) parsed all of them but one, and changed none (they do not use the removed APIs). Repositories whose own `util` module has the same names were left alone.

## Kiro Crew: Reap Watch
**What it is.** A tool that watches a list of repositories, scans each with Reap every week, compares with the last scan and reports what is new and what got fixed. It exists as a command line tool (`reap-watch/`), as a skill (`.kiro/skills/reap-watch`), and as a Kiro Crew **app** (`reap-watch/crew-app/reap-watch`): a dashboard page, a backend, an agent, a skill and two weekly jobs.
**How Crew built it.** Two spec files, `reap-watch/TASK.md` and `reap-watch/crew-app/TASK.md`, were given to Kiro Crew 0.14.1 on 3 December 2026. The CLI took about 6 minutes and 6.8 credits (27 tests). The app took about 13 minutes and 20 credits (30 tests). The git history of `reap-watch/` is Crew's own commits.
**What went wrong first.** `kirocrew run TASK.md` split the spec into 16 tasks and then stopped: its first two tool calls were refused, because an unattended run has no one to approve them. We ran it again with `kirocrew chat --headless --approval-mode trust`, which approves tools for that one run (audited). On macOS Crew has no OS sandbox, so the spec's rule "write only in this folder" was an instruction, not a fence. We checked afterwards: the Reap repository had no change and `vendor/reap.mjs` was identical. Crew also refused to work around two gates itself: the gateway would not install the app for a process it could not identify as the owner (we ran `kirocrew app install` from our own terminal), and enabling it needed the user to trust the app in the dashboard.
**What the tests found that Crew's own run did not.** Running the finished app: (1) the weekly job failed with "Operation not permitted". Crew had listed `data/agent` in `agentReadOnlyDirs`, and the OS sandbox then also stopped the job from writing its digest there. We removed that line (version 0.1.2) and the job succeeded. (2) One backend test compared `/var/...` with `/private/var/...` (a macOS link) and failed. We fixed the test.
**What we changed by hand after Crew.** The app icon (the Reap pumpkin as a transparent PNG, and a ghost in the sidebar), the test fix, the removed `agentReadOnlyDirs` line and the wording about it, and a duplicate cron job of our own.
**What was checked in the real Crew dashboard** (opened in a browser, 3 December 2026): the sidebar entry, the page, adding two repositories, refusing `../etc/passwd`, "Run now", and the digest with 2 new vulnerable dependencies. **Also checked:** after the first push, the app was uninstalled and installed again from the public repository with `kirocrew app install https://github.com/Ankii1510/reap.git --ref main --subdirectory reap-watch/crew-app/reap-watch`. It installed version 0.1.2 and arrived disabled, as the docs say. **Not checked:** the Crew App Store listing (the app is not in the official registry, we have not opened that pull request), a Monday run by the clock (we triggered the jobs by hand), and the agent over several weeks.
**Honest scope.** For the Crew prize, the thing Crew built is Reap Watch, a small part of this project. The skill wrapper `.kiro/skills/reap-watch` and the Watch card on the home page were written in the IDE.
## Third-party tools and services
OSV.dev (advisories for npm, PyPI, crates.io, Go, RubyGems, Packagist and Maven), the GitHub REST API (reading repositories in the browser), Docker (the Verify sandbox), GitHub Actions (Verify without our own server), Vercel (hosting), the `skills` installer (`npx skills add`), acorn and Babel's parser (reading code), the TypeScript compiler (a test oracle), fast-check and Vitest (tests), Playwright and ffmpeg (the demo video). None needs a paid key. Of these, only the MCP server and the skills are Kiro integrations. The rest are ordinary dependencies.
## Numbers
Worker: 217 tests run, 27 more need Docker. Web: 128. Reap: 36 (CLI, MCP server, skill, plugin). Counted on 2 December 2026, after the multi-language and Revive changes below.
## Multi-language Scan (added after the first release)
Scan now reads 24 languages for long files and old comments, and dependency files for npm, PyPI, crates.io, Go, RubyGems, Packagist and Maven. Checked by hand on `psf/requests` and `BurntSushi/ripgrep` with the CLI, and against live OSV.dev answers for old Python, Go, Ruby, PHP and Java packages. Unused-file detection stays JavaScript and TypeScript only.

## Revive: named imports and bare references (added after the first release)
`import { isString } from 'util'`, `const { F_OK } = require('fs')` and a bare use such as `list.filter(isString)` are now rewritten. A real bug was found on the way: a line like `import { isString, inspect } from 'util'` kept the dead name after the rewrite, and Node 25 stops such a file with "does not provide an export named 'isString'" (checked by hand). Dead names now leave the import line. The rewritten files are run on the Node 25 of the development machine, and compared with Node 22 and 24 in Docker.

## Verify in GitHub Actions (added after the first release)
`.github/workflows/reap-verify.yml` runs the reap-verify skill on any public repository in GitHub's runner. First public run: https://github.com/Ankii1510/reap/actions/runs/46922496615 (simple-node-logger, Verified, 784 of 784 calls equal). Only people with write access to the repository can start it, because it runs the code of the library it is given.
