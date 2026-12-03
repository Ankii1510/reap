# Reap

Find what is dead in a repository (JavaScript, TypeScript, Python, Ruby, Go, Rust, Java and more), revive what is worth keeping, check that nothing changed, and keep watching. Built with Kiro for Kiroween 2026 (category: **Resurrection**). The Watch part, `reap-watch/`, was written by Kiro Crew (bonus entry: Best Kiro Crew App).

Three steps, one name (plus a fourth, **Watch**, below):

| Step | What it does | Where it runs |
| --- | --- | --- |
| **Scan** | Draws unused files, vulnerable dependencies, oversized files and old TODOs on a graveyard map | In your browser. No server, no key. |
| **Revive** | Rewrites Node.js APIs that newer versions removed, and gives you a patch | In your browser, in the CLI, in an MCP server, as a skill |
| **Verify** | Revives an abandoned npm library, then runs the old and the new code side by side and says `VERIFIED`, `UNSAFE` or `INCONCLUSIVE` | In Docker sandboxes, in GitHub Actions, or as a skill on your own machine |
| **Watch** | Scans a list of repositories every week and says what is new and what got fixed | On your machine: a skill, a command line tool, or an app in Kiro Crew |

**Live app:** https://reap-web-live.vercel.app (Scan and Revive work there. Verify needs a machine with Docker, so the page tells you how to run it yourself.)
**Demo video:** see the Devpost submission (2 minutes 52 seconds).

![Reap's graveyard map with the details of a vulnerable package](docs/screenshots/reap-map.png)

## Scan

Paste any public GitHub repository, or pick one of four bundled samples. Reap reads JavaScript, TypeScript, Python, Ruby, Go, Rust, Java, Kotlin, C, C++, C#, PHP, Swift and a few more languages. Dependencies are read from `package.json`, `requirements.txt`, `poetry.lock`, `Pipfile.lock`, `Cargo.lock`, `go.mod`, `Gemfile.lock`, `composer.lock` and `pom.xml`, and checked in OSV.dev.

| Creature | What it is |
| --- | --- |
| Tombstone | A file that no entry point, test or config file reaches through imports |
| Zombie | A dependency version with known advisories in OSV.dev |
| Haunted house | A file over 400 lines (test files are not counted) |
| Ghost | A TODO, FIXME or HACK comment in a file that has not changed for a year |

Click a creature to see the path, why it was flagged and a command you can copy (`git rm -- file`, `npm uninstall name`, `git blame -L n,n -- file`). **Export Markdown checklist** saves every finding with its command.

### Honest limits
- **Unused files are found only in JavaScript and TypeScript**, because only those imports are followed. For other languages Reap reports vulnerable dependencies, long files and old comments. Revive and Verify are for Node.js code only.
- Checked on real repositories from the command line: `psf/requests` (Python) and `BurntSushi/ripgrep` (Rust, 73 locked crates). Advisories were checked live for PyPI, Go, RubyGems, Packagist and Maven packages. The other languages are covered by unit tests only.
- Unused files are estimates. Files loaded by a computed name, or by a tool the scanner does not know, can look unused.
- GitHub's REST API has no line-level history, so "old" means the file's last commit is older than a year.
- Without a token GitHub allows 60 requests an hour per connection. A scan uses 2 to 17. The number of file ages looked up is capped.
- At most 400 source files of at most 300 KB are read per repository.
- It understands monorepos (one `package.json` and `tsconfig.json` per package) and `tsconfig` path aliases, but not `extends` or bundler aliases.
- Revive handles `util.is*` and `fs.F_OK` through `require`, default, namespace and named imports, including a bare use such as `list.filter(isString)`. It leaves a name alone when the file declares it twice, or assigns to `util` itself. A shorthand property (`{ isString }`) is not rewritten, and then its import stays. A file the parser cannot read is skipped, and it says so.

## Revive

![Revive shows a patch for removed Node.js APIs](docs/screenshots/reap-revive.png)

Revive rewrites `util.isString` and the other removed `util.is*` helpers, and `fs.F_OK` and its siblings. It also follows a name taken out of a module (`import { isString } from 'util'`, `const { F_OK } = require('fs')`), including a bare reference such as `list.filter(isString)`, and removes a name that Node no longer exports from the import line, which would otherwise stop the file from loading in Node 23 and newer. It reads JavaScript with `acorn` and TypeScript, TSX and JSX with Babel's parser, understands `require` and ES `import` (default, namespace, named, and `import x = require()`), changes only the exact ranges it understands, and prints a unified diff that `git apply` accepts (a property test applies random diffs with the real `git`). In TypeScript the result keeps the type narrowing of the original (`util.isError(e)` becomes a call with a type predicate), is checked with the real TypeScript compiler, and a now-unused `import util from 'util'` line is removed. It never touches test files or `.d.ts` files. It is **a rule-based patch that was not executed**. It is not proof that behavior is unchanged. For proof, use Verify.

## Watch (built with Kiro Crew)
**Reap Watch** (`reap-watch/`) keeps an eye on a list of repositories: every week it scans each one with Reap, compares with the last scan and writes a digest of what is **new** and what got **fixed**. It exits 1 when a new vulnerable dependency appeared, so a scheduler can alert you. It runs on your machine, not on the site (a site cannot run on a schedule or remember earlier scans).
- **As a skill:** `npx skills add Ankii1510/reap --skill reap-watch --agent kiro-cli -y`, then ask your agent to watch some repositories. Skill: `.kiro/skills/reap-watch`.
- **As a Kiro Crew app** (a dashboard page, an agent that names the one thing to fix first, two weekly jobs): `kirocrew app install https://github.com/Ankii1510/reap.git --ref main --subdirectory reap-watch/crew-app/reap-watch`, then enable it in Apps, Library.
- **As a command line tool:** `node reap-watch/bin/reap-watch.mjs add psf/requests`, then `run`.
![The Reap Watch app in the Kiro Crew dashboard, after a first scan of two repositories](docs/screenshots/reap-watch-crew.png)

Reap Watch was written by Kiro Crew from two spec files (`reap-watch/TASK.md`, `reap-watch/crew-app/TASK.md`), and the git history of `reap-watch/` is Crew's own commits. What went wrong, what we fixed by hand and what was not checked is in [docs/KIRO_USAGE.md](docs/KIRO_USAGE.md). Reap Watch only reads files, and it says what it did not check: unused files only for JavaScript and TypeScript, comment age from a shallow clone, and the vulnerability check needs the network.

## Verify
**See a finished run:** [GitHub Actions run of simple-node-logger](https://github.com/Ankii1510/reap/actions/runs/46922496615). The workflow `.github/workflows/reap-verify.yml` runs the Verify skill in GitHub's own runner (a fresh virtual machine, Node 24, no Docker of ours). Tests went from 45 of 49 to 49 of 49, and all 784 compared calls gave the same result. Anyone with write access to a fork can start it with "Run workflow" and any public `owner/name`. Visitors without write access can read the run but cannot start one.

![A finished ritual: the gravestone has become a living card](docs/screenshots/ritual-done.png)

1. **Autopsy.** The repository is cloned and tested in a sandbox with no network. Tests, vulnerabilities and outdated packages are measured and turned into a vitality score.
2. **Ritual.** Dependencies are updated. Removed Node.js APIs are rewritten by the same rules as Revive. A model is asked only for what is left, and a patch that edits a test file is thrown away.
3. **Verification.** The revived package runs next to the original on the same generated, seeded inputs. Differences are listed with the input that caused them.
4. **Report.** A Resurrection Report in which every number comes from a measurement, and a patch.

A real example, run in the sandbox: [simple-node-logger](docs/examples/simple-node-logger.md), an npm library with about 28,500 downloads a week whose last release was in August 2021. Tests went from 45 of 49 to 49 of 49, the score from 54 to 63, and verification found no behavior change.

Try it without Docker, with any coding agent, on a bundled 2014-style library: `./scripts/demo-verify.sh`. It shows 3 of 5 tests passing, the rewrite, 5 of 5, `VERIFIED` (336 of 336 calls the same), and then a quiet change that keeps every test green and is caught as `UNSAFE`.

The web version needs Docker. Engines (pick one in `.env`):

| Setting | Engine |
| --- | --- |
| `NO_MODEL=1` | Rule-based steps only. Needs no key. |
| `KIRO_API_KEY` | Kiro CLI in headless mode, inside a container. Needs a paid Kiro plan. |
| `LLM_BASE_URL` and `LLM_API_KEY` | Any OpenAI-compatible endpoint (for example Gemini's). |
| `ALLOW_HOST_ENGINE=1` | Your own `kiro-cli login`. Development only. |

## Use Reap in Kiro and other agents

Install the skills into a project with one command, then ask your agent in plain words ("find dead code in this project", "fix the removed Node APIs", "revive this library and prove nothing changed"):

```bash
npx skills add Ankii1510/reap                    # pick the skills and your agent from a list
npx skills add Ankii1510/reap --skill reap --agent kiro-cli -y   # only Scan and Revive, for Kiro, no questions
```

It copies the skill into the project (for Kiro, `.kiro/skills/reap`). The script inside needs only Node.js 18 or newer.

Or give any coding agent that can run commands this one line: *"Read https://raw.githubusercontent.com/Ankii1510/reap/main/docs/INSTALL_FOR_AGENTS.md and follow it."*

Nothing here needs a key or Docker. Scan and Revive only read files. Verify runs the library's own tests, so use it on code you would run yourself.

| What | Where |
| --- | --- |
| **Desktop apps** (Claude, Codex, ChatGPT desktop) | MCP server as one file, skill ZIPs, copy-paste steps: the web app's `/install` page, and [docs/INSTALL_FOR_AGENTS.md](docs/INSTALL_FOR_AGENTS.md), which an agent can follow from one link |
| **Plugin** (Kiro power, Claude Code plugin) | `plugins/reap/`. Install steps in [plugins/reap/README.md](plugins/reap/README.md) |
| Skills | `.kiro/skills/reap` (Scan, Revive), `.kiro/skills/reap-verify` (Verify), `.kiro/skills/modernize-node-apis` (Revive only), `.kiro/skills/reap-watch` (Watch) |
| CLI | `node .kiro/skills/reap/scripts/reap.mjs scan . --offline`, `revive . --check`, `revive . --apply`, `checklist .` |
| MCP server | `reap/src/mcp.ts` with `reap_scan`, `reap_revive`, `reap_checklist`. Started by `.kiro/settings/mcp.json` |
| Hooks | `.kiro/hooks/`: removed-API check on save, a summary after each spec task, and a guard that tells the agent never to edit test files while reviving |

`reap_revive` is a dry run unless `apply: true`, writes only files that its patch names, refuses paths outside the folder and symbolic links, and refuses a file that changed since the scan.

## Run it

Needs Node 22.12 or newer.

```bash
npm install
npm run dev:web                 # http://localhost:3000, no other setup
```

For Verify in the browser you also need Docker:

```bash
npm run docker:build            # sandbox images, once
cp .env.example .env            # set WORKER_SECRET and one engine (NO_MODEL=1 needs no key)
npm run setup:web-env           # copies the worker address and secret to web/.env.local
npm run dev:worker              # http://127.0.0.1:8787
```

The live site runs on Vercel (root directory `web`, deployed from this repository). Any host that runs Node works for the web app (`railway.json` is also included). The worker needs a machine where it can start containers.

## Check it

```bash
npm run typecheck && npm run lint
npm test                                          # worker, web and reap
RUN_DOCKER_TESTS=1 npm test --workspace worker    # also runs real containers
npm run skill:build                               # rebuild skills and the plugin; tests fail if they are stale
(cd reap-watch && npm test)                       # Reap Watch, no network
(cd reap-watch/crew-app/reap-watch && python3 -m unittest discover -s tests)   # the Crew app's backend
```

## Layout
- `web/` Next.js app: home page, Scan and Revive (`web/src/analyzer` holds all the analysis), the Verify ritual page, API routes in front of the worker
- `reap/` Reap for a local folder: CLI and MCP server
- `reap-watch/` Reap Watch, written by Kiro Crew: the command line tool, the specs it was written from, and the Crew app in `crew-app/reap-watch`
- `plugins/reap/` the plugin (generated from the skills and the MCP server)
- `worker/` the Verify pipeline, sandbox control, HTTP API with server-sent events
- `shared/` event types and the codemod, used by the worker and the browser
- `docker/` sandbox images
- `.github/workflows/reap-verify.yml` Verify in GitHub Actions
- `scripts/` build and demo scripts, and `scripts/record-demo` (how the demo video was recorded)
- `.kiro/` specs, steering, hooks, MCP config and skills used to build this. How Kiro was used is written up in [docs/KIRO_USAGE.md](docs/KIRO_USAGE.md)

Internal package names (`@necromancer/*`) and the first spec folder (`.kiro/specs/necromancer`) keep the project's first codename.

## License
MIT
