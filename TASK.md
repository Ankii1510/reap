# Reap Watch

Build **Reap Watch** in this folder (`/Users/ankitkhandelwal/kiro/reap-watch`). Do not read, write or run anything outside it, except `/tmp` for scratch files. Do not push to any git remote and do not create one. Commit locally only, with `git -c user.name="Ankit Khandelwal" -c user.email="puja.khandelwal142@gmail.com"`, and never change git config.

## What it is
A small command line tool that keeps an eye on a list of repositories. Each time it runs, it scans every repository with Reap (a dead-code scanner that is already here as `vendor/reap.mjs`), compares the result with the previous run, and writes a digest of what is **new** and what got **fixed**. It is meant to run on a schedule, so it must be safe to run unattended and must say through its exit code when something new and serious appeared.

The theme is Resurrection: old projects get older every week. New vulnerable packages appear in them without anyone touching them. Reap Watch notices.

## Rules for the build
- Node.js 20 or newer, ES modules, **no runtime dependencies** (only Node built-ins). Tests use `node:test`. `npm test` runs them. No TypeScript build step: plain `.mjs` files with JSDoc where it helps.
- `vendor/reap.mjs` is a bundled file from another project. **Never edit it.** Call it as a child process: `node vendor/reap.mjs scan <dir> --json [--offline]`. It prints one JSON document on stdout. Exit code is 0 on success, 2 on bad input.
- Never put untrusted text into a shell string. Use `execFile` with an argument array. Never run any code that is inside a scanned repository (no `npm install`, no tests). Scanning only reads files.
- Validate input at the edge: a repository is either `owner/name` (letters, digits, `_`, `.`, `-` only, both parts non-empty, no `..`) which means `https://github.com/owner/name`, or a path to a local folder that is a git repository (used for tests and demos).
- Everything written into HTML must be escaped. Findings contain text from other people's repositories.
- Be honest in all output. Do not claim a repository is "clean". Say what was checked (the `stats` and `notes` from the scan are in the JSON, keep them).

## Shape of the scan JSON (from `vendor/reap.mjs scan <dir> --json`)
```json
{
  "repo": "old3",
  "stats": { "treeFiles": 2, "sourceFiles": 1, "skippedFiles": 0, "dependencies": 1, "undatedComments": 1, "languages": { "Python": 1 } },
  "notes": ["text"],
  "findings": [
    { "id": "vulnerable-dependency:PyPI:requests", "kind": "vulnerable-dependency", "title": "requests@2.19.0", "path": null,
      "reason": "10 known advisories ...", "command": "pip uninstall requests", "altCommand": "pip install --upgrade requests" }
  ]
}
```
`kind` is one of `unused-file`, `vulnerable-dependency`, `oversized-file`, `old-comment`. `path` and `line` can be missing or null. Treat the `id` field as the identity of a finding when it exists. If it does not, use `kind + ":" + (path ?? title) + ":" + (line ?? "")`.

## Commands (`bin/reap-watch.mjs`, also `npm start -- <command>`)
Data lives in a data folder: `$REAP_WATCH_HOME` if set, otherwise `./data`. Never write anywhere else.
- `add <repo>`: add to `data/repos.json`. Adding twice is not an error and does not duplicate. Print what happened.
- `remove <repo>`: remove it. Removing an unknown repo exits 2 with a clear message.
- `list`: print the watched repositories and the date of their last successful run.
- `run [--offline] [--repo <repo>]`: for each watched repository (or the one given): get or update a shallow clone in `data/cache/<safe-name>/` (`git clone --depth 50`, or `git fetch --depth 50` plus a hard reset on a later run, using `execFile`), run the scan, save the result as `data/history/<safe-name>/<ISO timestamp with colons replaced>.json`, compare with the previous snapshot of that repository, and then write `data/out/digest.md` and `data/out/index.html`. One repository failing (clone error, scan error, timeout after 5 minutes) must not stop the others. The failure is shown in the digest and counted.
- `diff <repo>`: print the comparison of its last two snapshots.
- `help`.
Exit codes of `run`: `0` nothing new and serious, `1` at least one **new** `vulnerable-dependency` finding in any repository (the heartbeat uses this), `2` bad usage or invalid data, `3` every repository failed. The first run of a repository has no previous snapshot: all its findings count as "first seen", and only vulnerable dependencies make the exit code 1.

## Comparison
For a repository with a previous snapshot: `new` (id not in the previous one), `fixed` (in the previous one, gone now), `unchanged`. Also report the change in each count by kind. Keep the comparison in a pure module (`src/compare.mjs`) that takes two parsed scan results and returns plain data, so it can be tested alone.

## Output
- `digest.md`: a title with the date, then one section per repository: counts, `New` (up to 20, with the reason and the fix command), `Fixed`, a line with the scan's notes, and failures. Start with a summary table of all repositories. End with one honest sentence about what this does not prove.
- `index.html`: one self-contained file (inline CSS, no JavaScript, no external requests) with the same information, readable on a phone, dark Halloween-ish colors with good contrast (text must be easy to read), a table of repositories, and expandable `<details>` per repository. All dynamic text escaped.

## Tests (must be real, and must not use the network)
Use `node:test`. Cover at least: the comparison module (new, fixed, unchanged, first run, findings without `id`); repo name validation (reject `../x`, `a/b/c`, empty parts, shell characters); `add` twice and `remove` unknown; HTML escaping of a finding whose title is `<script>alert(1)</script>`; exit codes of `run` for the four cases above. For `run` tests, set `REAP_WATCH_SCANNER` to a path of a fake scanner script that prints canned JSON (the tool must support that variable: when set, it runs `node $REAP_WATCH_SCANNER <dir> ...` instead of `vendor/reap.mjs`), and use temporary local git repositories (created in the test with `git init`) as watched repositories. One test must run the real `vendor/reap.mjs` with `--offline` on a temporary local git repository holding a `requirements.txt` and a long file, to prove the real scanner and the tool work together.

## README.md
What it is, how to run it, the commands, the exit codes, how to run it every week (`cron` line and a note that Kiro Crew can run it as a scheduled job), and an **Honest limits** section: it only reads files; age of comments depends on git history depth (`--depth 50`); the vulnerability check needs network to OSV.dev and is skipped with `--offline`; unused files are found only for JavaScript and TypeScript. Also a section "Built with Kiro Crew" that says in two or three plain sentences that this project was written by Kiro Crew from this `TASK.md`, without claiming anything that did not happen.

## Done means
1. `npm test` passes with no skipped tests.
2. A manual smoke run works: create a temporary git repository that holds `requirements.txt` with `requests==2.19.0` and a Python file, then `REAP_WATCH_HOME=<tmp> node bin/reap-watch.mjs add <that path>`, then `run` (needs network for OSV; if there is none, say so and use `--offline`), then `list`, and open `data/out/digest.md`. Show the real output in your final message. A second `run` must report everything as unchanged.
3. `git log` shows small commits with plain messages.
4. Your final message says what you built, what you tested and how, and anything that does not work or was not checked. Do not say something works if you did not run it.
