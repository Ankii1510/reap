---
name: reap-verify
description: Revive an abandoned npm library so it works on modern Node.js, and prove that its behavior did not change. Use when asked to revive, repair, resurrect or modernize a dead, unmaintained or old JavaScript or Node.js library, when its tests fail on a new Node version (for example "util.isString is not a function"), or when a repair must be checked against the original code. Works with any agent that can run shell commands. Needs no API key and no Docker.
license: MIT
compatibility: Needs Node.js 18 or newer, git, npm and network access (to install packages, and to fetch Node 22 through npx for the comparison). It runs the repository's own tests and code on this machine, with no sandbox.
metadata:
  author: reap
  version: "1.0"
---

# Reap Verify: revive a dead npm library, and prove it

You are the repair model. The script `scripts/reap-verify.mjs` does everything that can be measured: it runs the tests, scores the repository, rewrites removed Node.js APIs with a parser, compares the revived package with the original, and writes the report. **Every number you tell the user must come from the script's output, never from your own estimate.**

Below, `N` stands for `node .kiro/skills/reap-verify/scripts/reap-verify.mjs`. Run `N --help` for all options.

## Before you start

1. Work on a git branch or a copy of the library. Do not use a folder with changes you want to keep.
2. Commit the original state if it is not committed (`git add -A && git commit -m original`). Note the commit: `BASE=$(git rev-parse HEAD)`. Verification compares against it, so it must be the code from before your changes.
3. This runs the repository's tests and code on this machine without a sandbox. Use it only on code you would run yourself. For a repository you do not trust, use the Reap worker (see the repository README), which runs everything in containers with no network.
4. Never edit test files (`test/`, `tests/`, `__tests__/`, `*.test.*`, `*.spec.*`), fixtures or lockfiles by hand. A repair that needs a changed test is not a repair.

## The ritual

1. **Autopsy.** `N autopsy . --save /tmp/before.json`. Read what failed at the end of the output. It also installs the dependencies without running install scripts.
2. **Rewrite removed APIs first.** `N modernize . --dry-run`, then `N modernize .`. It rewrites `util.isString` and the other removed `util.is*` helpers, and `fs.F_OK` and friends, into equivalent code. Do this before you touch any code by hand. See the skill `modernize-node-apis` for the full list and what it leaves alone.
3. **Autopsy again.** If every test passes, go to step 5.
4. **Repair (your part).** Follow `references/repair-rules.md`. In short: read the failing output and the code it points to, make the smallest edit that fixes it, keep the public API and behavior exactly the same, run autopsy again, and keep the edit only if more tests pass than before. Otherwise undo it (`git checkout -- <file>`). Stop after 8 attempts or when two attempts in a row change nothing, and tell the user what is still failing.
5. **Final autopsy.** `N autopsy . --save /tmp/after.json`.
6. **Verify.** `N verify . --base $BASE --save /tmp/verify.json`. It runs the original (from `BASE`) and your revived package on the same generated inputs and compares the results. If the original is broken on the Node you are running, it finds the newest older Node where it works (it fetches one with `npx node@22`).
   - Exit code 0, `VERIFIED`: nothing differs.
   - Exit code 1, `UNSAFE`: the output lists each difference with the input. Restore the original behavior for every one, including the error type and message when the original threw. Then run verify again with the same `--seed` it printed, so the inputs are the same. Make at most two such rounds. If it is still `UNSAFE`, say so. Do not hide it.
   - Exit code 3, `INCONCLUSIVE`: nothing could be compared, for example because the original does not load on any Node version. This is not a pass. Say so.
7. **Report.** `N report . --before /tmp/before.json --after /tmp/after.json --verify /tmp/verify.json --attempts <how many repairs you made> --agent "<your name>" --out RESURRECTION.md`.
8. **Tell the user** the score before and after, the tests before and after, the verification verdict, the files that changed, and the remaining problems from the report. Point them to `RESURRECTION.md` and to `git diff $BASE`.

## Limits
- Verification calls the library's exported functions with generated inputs. If they write files, open sockets or start timers (a logger, a server), do not run Verify with this skill: it has no sandbox. Use the Reap worker, which runs everything in a container with no network and read-only folders. See `docs/examples/simple-node-logger.md`.
- Some library tests depend on the clock or the time zone. If a test fails with a time that is off by 30 or 45 minutes, run with `TZ=UTC`.

## What you must not do

- Do not say a library is verified unless the script printed `VERIFIED`.
- Do not change a test, a fixture or a lockfile, and do not delete or skip a failing test.
- Do not change what a function returns, throws or accepts in order to make a test pass, unless the original code did the same on the Node version it was written for.
- Do not add dependencies unless the failure cannot be fixed without one, and say so when you do.

## Limits to state honestly

- Verification calls exported functions with up to 3 arguments and generated values (primitives, special numbers, arrays, plain objects). Classes, callbacks, streams and stateful behavior are not exercised. A pass is evidence, not a proof.
- The vitality score has parts a revival cannot change, such as the age of the last commit and vulnerabilities in dependencies you may not upgrade.
- Only npm packages with a real `test` script are supported.
