# Reap Watch

Reap Watch is a Kiro Crew app. It keeps a list of GitHub repositories (`owner/name`), scans each one every week with [Reap](engine/vendor/reap.mjs), and compares the result with the last scan. It shows what is **new** and what got **fixed**, with the reason and the command that would fix each finding. A weekly agent, `reap-watch-triage`, reads the result and tells you the one thing to fix first.

What appears in Kiro Crew once the app is on: a dashboard page at `/apps/reap-watch`, an agent called `reap-watch-triage`, a skill called `reap-watch`, and two weekly scheduled jobs.

**Get started:** `kirocrew app install /path/to/reap-watch`, then `kirocrew app enable reap-watch`, open **Reap Watch** in the sidebar and add a repository.

## What Reap finds

Four kinds of finding, in the order the agent suggests fixing them:

1. **Vulnerable dependency** (checked against OSV.dev, needs the network)
2. **Long file** (over 400 lines)
3. **Old comment** (a TODO-style comment that is old by git history)
4. **Unused file** (JavaScript and TypeScript only)

## Install

Needs Node.js 20 or newer, `git` and `python3` on the machine that runs the gateway. The built page (`ui/dist/index.mjs`) is committed, so installing needs no build step.

```
kirocrew app install /path/to/reap-watch
kirocrew app enable reap-watch
```

To change the page, rebuild it and update the app:

```
cd ui && npm install && npm run build
kirocrew app update reap-watch      # or install again from the folder
```

## Use it

1. Open **Reap Watch** in the dashboard sidebar.
2. Type `owner/name` (for example `psf/requests`) under **Add repository** and press **Add repository**.
3. Press **Run now**. A progress bar shows while it runs. Only one run can go at a time.
4. Read the table (status, last successful run, finding counts, how many are new) and the digest below it: **New** and **Fixed** findings, each with its reason and its fix command. The commands are text. Nothing in this app runs them.
5. **Remove** stops watching a repository. Its saved scans stay on disk.

The first scan of a repository has nothing to compare with, so every finding is listed as new and the page says so. The second scan shows real changes.

## The weekly job (which kind, and why)

The manifest has two jobs, both Mondays:

| Time | Job | Uses a model? |
| --- | --- | --- |
| 09:00 | `reap-watch-run`: a `command` job that runs `backend/watch.py`. It scans, then writes `data/agent/digest.json`. | No |
| 09:30 | `reap-watch-triage`: wakes the agent, which reads that file and answers. | Yes |

I used two jobs because the manifest has no job type that runs a command first and wakes an agent only when something is new. A `command` job never wakes a model, and an agent job always does. So the scan itself costs nothing, but the agent wakes every Monday, including quiet weeks (it then says nothing new was found and lists what was not checked). The scan runs without a model and the agent gets no shell, so the agent cannot start scans or run fixes. The 30 minute gap is a guess: if a scan takes longer, the agent sees a digest older than 2 days (or none) and says so instead of guessing. The job times use your computer's time zone (`"timezone": "local"`).

The agent has only `fs_read`, `grep` and `glob`. The folder it reads is `data/agent/`. It is not listed in `agentReadOnlyDirs`: we tried that first, and the OS sandbox then also stopped the weekly run job from writing the digest (found by running the job, fixed in 0.1.2). The agent cannot write anyway, because it has no tool that writes.

## Data and what leaves the machine

- Data folder: `~/.kiro/crew/apps/reap-watch/data/` (`repos.json`, `cache/` shallow clones, `history/` scan snapshots, `agent/digest.json`, `run-state.json`). Disabling keeps it. Uninstalling keeps it unless you choose to delete app data.
- Network: `git clone` / `git fetch` of the repositories you add, and the dependency check at OSV.dev. Nothing else. The page makes no external requests.

## Honest limits

- Reap only reads files. It never runs, builds or installs anything from a repository.
- Unused files are found only in JavaScript and TypeScript. Other languages are checked for long files and old comments only.
- The vulnerability check needs the network. If it did not run, the digest says so and earlier vulnerabilities are not reported as fixed.
- Clones are shallow (50 commits), so comment age is limited by that history.
- A scan that finds nothing does not mean a repository is clean. It means nothing was found in what was checked. Reap cannot see vulnerabilities OSV.dev does not know about, or dependencies it cannot parse.
- The web API accepts `owner/name` only (GitHub). Local folders can be added with the command line tool, not through this app's page.
- Only public repositories that `git clone` can reach without a password work.
- Not tested: a scan that hits the 5 minute per-repository limit, and a run longer than the 30 minute limit of the backend call (the run is then reported as timed out).

## Development

```
python3 -m unittest discover -s tests -v     # backend and engine sync tests, no network
cd ui && npm install && npm run typecheck && npm run build
scripts/sync-engine.sh                       # re-copy bin/, src/, vendor/ into engine/
```

- `engine/` is a plain copy of the command line tool in the folder above this app (`../../bin`, `../../src`, `../../vendor`). Never edit it. `tests/test_engine_sync.py` fails when it differs from the source; run `scripts/sync-engine.sh` to fix that. An installed app has no source folder next to it, and that test is skipped there.
- `backend/server.py` is Python standard library only. It listens on `127.0.0.1` on the port the gateway gives it (`PORT`), answers `/health`, and refuses any request without the gateway's `X-KiroCrew-Proxy` signature. It calls the CLI with `subprocess.run([...])` argument lists, with a time limit, and with `REAP_WATCH_HOME` set to the app's data folder.
- Environment variables for tests: `REAP_WATCH_CLI` (another CLI script), `REAP_WATCH_NODE`, `REAP_WATCH_HOME`, `REAP_WATCH_ALLOW_UNSIGNED=1` (only when running the server by hand).

| Method and path | Does |
| --- | --- |
| `GET /api/repos` | watched repositories, last successful run, counts, new count |
| `POST /api/repos` `{"repo": "owner/name"}` | add |
| `DELETE /api/repos/<owner>/<name>` | remove |
| `POST /api/run` | start a run in the background (202); 409 if one is going |
| `GET /api/run` | `{running, startedAt, last}` |
| `GET /api/digest` | per repository: counts, `new`, `fixed` (reason, command), notes |

## Built with Kiro Crew

This app was written by Kiro Crew, an AI agent, from the task description in `TASK.md` (next to this folder). The agent wrote the code, the tests and this README, ran the tests, installed the app in this Crew and called the backend. A person has not reviewed the code line by line. See the final report of that session for what was and was not checked.
