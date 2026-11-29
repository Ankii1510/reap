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
- `.kiro/` specs, steering and the `modernize-node-apis` Agent Skill that were used to build this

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

## The skill
`.kiro/skills/modernize-node-apis` is the same codemod as a portable Agent Skill with a single-file script. Any agent that can run a shell command can use it: `node .kiro/skills/modernize-node-apis/scripts/modernize.mjs <dir> --dry-run`. Rebuild it with `npm run skill:build`.

## Limits
Public npm packages with a real test script only. Verification calls exported functions with up to three arguments, so classes, callbacks, streams and stateful behavior are not exercised. A passing check is evidence, not a proof.

## License
MIT
