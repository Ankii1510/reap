# Reap Watch

Reap Watch keeps an eye on a list of repositories. Each run scans every repository with Reap (`vendor/reap.mjs`, a dead-code and vulnerable-dependency scanner), compares the result with the previous run, and writes a digest of what is **new** and what got **fixed**.

Old projects get older every week: new advisories appear for packages nobody touched. Reap Watch is meant to run on a schedule and say so through its exit code.

Node.js 20 or newer. No runtime dependencies.

## Run it

```
node bin/reap-watch.mjs add octocat/Hello-World
node bin/reap-watch.mjs add /path/to/local/git/repo
node bin/reap-watch.mjs run
node bin/reap-watch.mjs list
```

`npm start -- <command>` does the same. Output goes to `data/out/digest.md` and `data/out/index.html` (one self-contained file, no JavaScript, no external requests).

## Commands

| Command | What it does |
| --- | --- |
| `add <repo>` | Watch a repository. Adding twice is fine. |
| `remove <repo>` | Stop watching. Unknown repository exits 2. |
| `list` | Watched repositories and the date of the last successful run. |
| `run [--offline] [--repo <repo>]` | Clone or update, scan, compare, write the digest. |
| `diff <repo>` | Compare the last two snapshots of a repository. |
| `help` | Usage. |

A repository is `owner/name` (letters, digits, `_`, `.`, `-`; means `https://github.com/owner/name`) or a path to a local folder that is a git repository.

Data lives in `$REAP_WATCH_HOME`, or `./data` if it is not set: `repos.json`, `cache/` (shallow clones), `history/<repo>/<timestamp>.json` (snapshots), `out/` (digest and page). Nothing is written elsewhere.

Setting `REAP_WATCH_SCANNER=/path/to/script.mjs` runs `node script.mjs <dir> --json [--offline]` instead of `vendor/reap.mjs` (used by the tests).

## Exit codes of `run`

| Code | Meaning |
| --- | --- |
| 0 | Nothing new and serious. |
| 1 | At least one **new** `vulnerable-dependency` finding in any repository. |
| 2 | Bad usage or invalid data (also: nothing watched, or another run in progress). |
| 3 | Every repository failed. |

On the first run of a repository all findings are "first seen"; only vulnerable dependencies make the exit code 1. One failing repository (clone error, scan error, 5 minute timeout) does not stop the others; it shows up in the digest.

## Run it every week

```
0 6 * * 1  cd /path/to/reap-watch && REAP_WATCH_HOME=/path/to/data node bin/reap-watch.mjs run >> /path/to/data/cron.log 2>&1
```

Kiro Crew can also run it as a scheduled job and use exit code 1 as the signal to tell you.

## Safety

Scanning only reads files. Reap Watch never runs `npm install`, tests or any other code from a scanned repository. Git and the scanner are started with argument arrays, never through a shell. Text from scanned repositories is escaped in the HTML and the markdown.

## Honest limits

- It only reads files. It does not run or build anything.
- The age of comments depends on git history depth. Clones are shallow (`--depth 50`), so older history is not seen.
- The vulnerability check needs network access to OSV.dev. With `--offline` it is skipped; the digest says so, and vulnerabilities from earlier runs are not reported as fixed in that run.
- Unused files are found only for JavaScript and TypeScript.
- A scan with no findings does not mean a repository is clean. It means Reap found nothing in what it checked; the `stats` and `notes` of each scan are kept in the snapshot and shown in the digest.
- The scan cannot see vulnerabilities that OSV.dev does not know, or dependencies it cannot parse.

## Tests

`npm test` runs the `node:test` suite. It uses no network: `run` tests use a fake scanner and temporary local git repositories, and one test runs the real `vendor/reap.mjs` with `--offline`.

## Built with Kiro Crew

This project was written by Kiro Crew (an AI agent) from the task description in `TASK.md`. The agent also wrote and ran the tests and a manual smoke run. A person has not reviewed the code line by line.
