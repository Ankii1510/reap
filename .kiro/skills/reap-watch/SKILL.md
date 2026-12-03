---
name: reap-watch
description: Keep an eye on a list of public GitHub repositories and report what is new since the last check. Use when asked to watch, monitor or track repositories for new vulnerable dependencies, long files, old TODO comments or dead files, to compare two scans over time, or to say what to fix first across several projects. Each run scans every repository with Reap (24 languages), compares with the previous run and writes a Markdown digest and a one-file HTML page. Needs no API key and no Docker. Reads files only and never runs code from a repository.
license: MIT
compatibility: Needs Node.js 18 or newer and git. The repositories are cloned shallowly (50 commits) from GitHub. The vulnerability check asks OSV.dev over the network and is skipped with --offline.
metadata:
  author: reap
  version: "1.0"
---
# Reap Watch: what is new in the repositories I watch
`scripts/reap-watch.mjs` does all the measuring. **Every number, file name and package you tell the user must come from its output or from `digest.md`, never from your own estimate.** Below, `W` stands for `REAP_WATCH_HOME=~/.reap-watch node .kiro/skills/reap-watch/scripts/reap-watch.mjs`. The data folder keeps the watch list, the clones and every earlier scan, so use the same one each time.
## Use
1. `W add owner/name` for each repository (letters, digits, `_`, `.`, `-`). A local git folder also works. `W list` shows the list and the last successful run.
2. `W run` clones or updates each repository, scans it, compares it with the previous scan, and writes `~/.reap-watch/out/digest.md` and `out/index.html`. Add `--offline` to skip the OSV.dev check. Add `--repo owner/name` to run one.
3. Exit code of `run`: **0** nothing new and serious, **1** at least one new vulnerable dependency, **2** bad usage, **3** every repository failed. Exit 1 is a result, not an error.
4. `W diff owner/name` compares the last two scans of one repository.
5. Read `digest.md` and tell the user the **one thing to fix first**: new vulnerable dependencies, then long files, then old comments, then unused files. Give the exact command that the digest prints. Do not run it unless the user agrees.
## What the first run means
The first run of a repository has nothing to compare with, so every finding is listed as "first seen". Say that. Do not call them new regressions.
## What you must not do
- Do not say a repository is clean. A scan with no findings means nothing was found in what was checked. The digest lists what was checked.
- Do not hide the notes. Unused files are found only in JavaScript and TypeScript. Comment age depends on a shallow git history. A run with `--offline` does not report earlier vulnerabilities as fixed.
- Do not run `npm install`, tests or any code inside a watched repository. Reap Watch only reads files, and so must you.
- Do not edit the watched repositories, and do not push anything.
## Running it every week
Any scheduler works: a `cron` line that runs `W run`, or Kiro Crew. There is also a Kiro Crew app, in `reap-watch/crew-app/reap-watch` of the repository, with a dashboard page and an agent that reads the digest.
