# Reap and Necromancer

Two tools for old JavaScript code, built with Kiro for Kiroween 2026 (category: **Resurrection**).

- **Reap** finds what is dead in a repository and draws it on a graveyard map. Its **Revive** step rewrites Node.js APIs that newer versions removed and hands you a patch. It runs in the browser, with no server and no key.
- **Necromancer** revives an abandoned npm library and checks that its public API still behaves the same, by running the old and the new code side by side in a sandbox.

**Live app:** https://web-production-a69e487a.up.railway.app (Reap works there. Necromancer needs a machine with Docker, so the page tells you how to run it yourself.)
**Demo video:** see the Devpost submission.

![Reap's graveyard map with the details of a vulnerable package](docs/screenshots/reap-map.png)

## Reap

Paste any public JavaScript or TypeScript repository, or pick one of three bundled samples.

| Creature | What it is |
| --- | --- |
| Tombstone | A file that no entry point, test or config file reaches through imports |
| Zombie | A dependency version with known advisories in OSV.dev |
| Haunted house | A file over 400 lines (test files are not counted) |
| Ghost | A TODO, FIXME or HACK comment in a file that has not changed for a year |

Click a creature to see the path, why it was flagged and a command you can copy (`git rm -- file`, `npm uninstall name`, `git blame -L n,n -- file`). **Export Markdown checklist** saves every finding with its command.

![Revive shows a patch for removed Node.js APIs](docs/screenshots/reap-revive.png)

**Revive** rewrites `util.isString` and the other removed `util.is*` helpers, and `fs.F_OK` and its siblings. It parses the code with `acorn`, changes only the exact ranges it understands, and prints a unified diff that `git apply` accepts (a property test applies random diffs with the real `git`). It never touches test files or TypeScript. It is **a rule-based patch that was not executed**. It is not proof that behavior is unchanged. For proof, use Necromancer.

### Honest limits
- Unused files are estimates. Files loaded by a computed name, or by a tool the scanner does not know, can look unused.
- GitHub's REST API has no line-level history, so "old" means the file's last commit is older than a year.
- Without a token GitHub allows 60 requests an hour per connection. A scan uses 2 to 17. The number of file ages looked up is capped.
- At most 400 source files of at most 300 KB are read per repository.
- It understands monorepos (one `package.json` and `tsconfig.json` per package) and `tsconfig` path aliases, but not `extends` or bundler aliases.

## Reap inside Kiro

The same analyzer runs on a local folder in four ways. Nothing here needs a key or Docker, and nothing runs code from the folder it reads.

| What | Where |
| --- | --- |
| CLI | `node .kiro/skills/reap/scripts/reap.mjs scan . --offline`, `revive . --check`, `revive . --apply`, `checklist .` |
| Agent skill | `.kiro/skills/reap/SKILL.md` (works with any agent that can read a skill and run a shell) |
| MCP server | `reap/src/mcp.ts`, tools `reap_scan`, `reap_revive`, `reap_checklist`. Started by `.kiro/settings/mcp.json` |
| Hooks | `.kiro/hooks/`: a removed-API check on save, a summary after each spec task, and a guard that tells the agent never to edit test files while reviving |

`reap_revive` is a dry run unless `apply: true`, writes only files that its patch names, refuses paths outside the folder and symbolic links, and refuses a file that changed since the scan.

## Necromancer

![A finished ritual: the gravestone has become a living card](docs/screenshots/ritual-done.png)

1. **Autopsy.** The repository is cloned and tested in a sandbox with no network. Tests, vulnerabilities and outdated packages are measured and turned into a vitality score.
2. **Ritual.** Dependencies are updated. Removed Node.js APIs are rewritten by the same parser rules as Revive. A model is asked only for what is left, and a patch that edits a test file is thrown away.
3. **Verification.** The revived package runs next to the original on the same generated, seeded inputs. Differences are listed with the input that caused them. The verdict is `VERIFIED`, `UNSAFE` or `INCONCLUSIVE`.
4. **Report.** A Resurrection Report in which every number comes from a measurement, and a patch.

It needs Docker. Engines (pick one in `.env`):

| Setting | Engine |
| --- | --- |
| `NO_MODEL=1` | Rule-based steps only. Needs no key. |
| `KIRO_API_KEY` | Kiro CLI in headless mode, inside a container. Needs a paid Kiro plan. |
| `LLM_BASE_URL` and `LLM_API_KEY` | Any OpenAI-compatible endpoint (for example Gemini's). |
| `ALLOW_HOST_ENGINE=1` | Your own `kiro-cli login`. Development only. |

The `necromancer` and `modernize-node-apis` skills in `.kiro/skills/` run the same ritual on your own machine with your own agent, with no key and no Docker. They run the repository's code without a sandbox, so use them only on code you would run yourself.

## Run it

Needs Node 22.12 or newer.

```bash
npm install
npm run dev:web                 # Reap at http://localhost:3000/reap, no other setup
```

For Necromancer you also need Docker:

```bash
npm run docker:build            # sandbox images, once
cp .env.example .env            # set WORKER_SECRET and one engine (NO_MODEL=1 needs no key)
npm run setup:web-env           # copies the worker address and secret to web/.env.local
npm run dev:worker              # http://127.0.0.1:8787
```

Deploy the web app anywhere that runs Node (`railway.json` is included). The worker needs a machine where it can start containers.

## Check it

```bash
npm run typecheck && npm run lint
npm test                                          # worker, web and reap
RUN_DOCKER_TESTS=1 npm test --workspace worker    # also runs real containers
npm run skill:build                               # rebuild the skill scripts; tests fail if they are stale
```

## Layout
- `web/` Next.js app: home page, Reap (`web/src/analyzer` holds all the analysis), Necromancer's ritual page, API routes in front of the worker
- `reap/` Reap for a local folder: CLI, MCP server
- `worker/` Necromancer pipeline, sandbox control, HTTP API with server-sent events
- `shared/` event types and the codemod, used by the worker and the browser
- `docker/` sandbox images
- `.kiro/` specs, steering, hooks, MCP config and skills used to build this. How Kiro was used is written up in [docs/KIRO_USAGE.md](docs/KIRO_USAGE.md)

## License
MIT
