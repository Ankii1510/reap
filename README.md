# Necromancer

Revive abandoned npm libraries. Paste a GitHub URL. Necromancer repairs the library for modern Node.js, then checks that its public API still behaves the same as the original, and hands you a report and a patch.

Built with Kiro for Kiroween 2026 (category: Resurrection).

![A finished ritual: the gravestone has become a living card, with the score, verification and report](docs/screenshots/ritual-done.png)

## How it works
1. **Autopsy.** The repository is cloned and tested in a sandbox with no network. Tests, vulnerabilities and outdated packages are measured and turned into a vitality score.
2. **Ritual.** Dependencies are updated. Node.js APIs that newer versions removed (`util.isString` and friends) are rewritten by a parser, with no model. A model is asked only for what is left, and a patch that edits a test file is thrown away.
3. **Verification.** The revived package runs next to the original on the same generated inputs (seeded, property-based). Differences are listed with the input that caused them. If a model made the repair, the evidence goes back to it for up to two correction rounds.
4. **Report.** A Resurrection Report (every number comes from a measurement) and a patch.

## Layout
- `web/` Next.js app: landing page, live ritual page, API routes in front of the worker
- `worker/` ritual pipeline, sandbox control, HTTP API with server-sent events
- `shared/` event types shared by both
- `docker/` images for the sandboxes (Node 24, Node 22 and 16 for baselines, Kiro CLI agent)
- `.kiro/` specs and steering used to build this, and the two Agent Skills described below

## Model engines (pick one in `.env`)
| Setting | Engine |
| --- | --- |
| `NO_MODEL=1` | Rule-based steps only. Needs no key. |
| `KIRO_API_KEY` | Kiro CLI in headless mode, inside a container. Needs a paid Kiro plan. |
| `LLM_BASE_URL` and `LLM_API_KEY` | Any OpenAI-compatible endpoint, for example a local FreeLLMAPI router. |
| `ALLOW_HOST_ENGINE=1` | Your own `kiro-cli login`. Development only. |

## Run it locally
Needs Node 22.12 or newer and Docker.
```bash
npm install
npm run docker:build            # sandbox images, once
cp .env.example .env            # then fill it in; at minimum WORKER_SECRET and one engine
npm run dev:worker              # http://127.0.0.1:8787
# in web/.env.local: WORKER_SECRET (same value) and WORKER_URL=http://127.0.0.1:8787
npm run dev:web                 # http://localhost:3000
```
Click "Try the sample" for a real run that needs no repository.

## Check it
```bash
npm run typecheck && npm run lint
npm test                                  # fast tests
RUN_DOCKER_TESTS=1 npm test --workspace worker   # also runs real containers
```

## The skills (use any LLM, no API key, no Docker)
Two portable [Agent Skills](https://kiro.dev/docs/skills/) live in `.kiro/skills/`. Any agent that can read a `SKILL.md` and run shell commands can use them: Kiro, Claude Code and others. The agent is the model, so nothing needs a key.

- **`necromancer`** is the whole ritual as a skill. The script does what can be measured (`autopsy`, `modernize`, `verify`, `report`) and the agent does the repair. Ask your agent: *"Use the necromancer skill to revive this library."*
- **`modernize-node-apis`** is only the rule-based rewrite of removed Node.js APIs.

```bash
S=.kiro/skills/necromancer/scripts/necromancer.mjs
node $S autopsy .  --save /tmp/before.json     # tests, vulnerabilities, vitality score, what failed
node $S modernize .                            # rewrite removed Node APIs, no model needed
node $S verify .   --base <original commit>    # original vs revived on the same generated inputs
node $S report .   --before /tmp/before.json --after /tmp/after.json --verify /tmp/verify.json
```
The skill runs the repository's own code on your machine without a sandbox, so use it on code you would run yourself. The web app is the sandboxed way to revive code you do not trust. Rebuild the scripts with `npm run skill:build`. A test checks that the committed scripts match the source.

## Limits
Public npm packages with a real test script only. Verification calls exported functions with up to three arguments, so classes, callbacks, streams and stateful behavior are not exercised. A passing check is evidence, not a proof.

## License
MIT
