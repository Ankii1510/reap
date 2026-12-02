# Example: simple-node-logger

A real, abandoned npm library revived by Reap's Verify, in the Docker sandbox (no network, read-only folders) on Node 24, with the rules-only engine (no model, no key).

| | |
| --- | --- |
| Library | [simple-node-logger](https://github.com/darrylwest/simple-node-logger) 21.8.12 |
| Commit | `4c86862` (11 August 2021) |
| npm | last release 11 August 2021, about 28,500 downloads a week when this was checked on 2 December 2026 |
| Run | 2 December 2026, seed 587998316 |

**What happened.** 4 of its 49 tests failed on Node 24 with `util.isDate is not a function`. Reap rewrote that one call, updated the dependencies within their ranges, and compared the old and the new code on generated inputs. The only change to the library's own code is this line:

```diff
--- a/lib/AbstractAppender.js
+++ b/lib/AbstractAppender.js
-                if (util.isDate( item )) {
+                if (util.types.isDate(item)) {
```

(The full patch also holds a regenerated `package-lock.json`, which is why it is large.)

**What this does not prove.** The library's exports are factories that create loggers and files, so the generated-input comparison tells little about them. The 49 passing tests carry most of the evidence here. The report below says the same under "What this does not prove".

**Same library in GitHub Actions.** [This public run](https://github.com/Ankii1510/reap/actions/runs/46922496615) used the skill, not the Docker worker, on a GitHub runner with Node 24 and the same seed (587998316): tests 45 to 49 of 49, 784 of 784 calls equal, Verified. It differs from the run above in two ways. The skill does not update dependencies, so the vulnerability counts stayed at 2 critical and 19 high and the score rose from 54 to 58 only. And the report says "Latest npm release: not found", because that lookup returned nothing there.

**Run it yourself.** `npm run dev:worker` and `npm run dev:web` (needs Docker), open http://localhost:3000, paste the repository address and press "Begin the ritual". Run this library only in the sandbox: its functions write log files, so do not run Verify on it with the skill, which has no sandbox.

---

# Resurrection Report: simple-node-logger

Repository: https://github.com/darrylwest/simple-node-logger

Last commit: 2021-08-11T14:19:29-07:00 (1938 days ago). Latest npm release: 2021-08-11T21:19:58.270Z.

Generated: 2026-12-02T14:23:07.748Z with rules only (no model).

**Verification: Verified: no behavior change found.**

## Vitality

| Measure | Before | After |
| --- | --- | --- |
| Vitality score (0 to 100) | 54 | 63 |
| Tests | 45 of 49 pass | 49 of 49 pass |
| Vulnerabilities | 2 critical, 19 high, 2 moderate, 3 low | 0 critical, 10 high, 0 moderate, 3 low |
| Outdated dependencies | 5 of 6 | 3 of 6 |
| Tests run on Node 24 | yes | yes |

The freshness part of the score (0 of 10) depends on the date of the last commit, so a revival cannot raise it.

## What changed

- `lib/AbstractAppender.js`
- `package-lock.json`

Repair attempts by the model: 0. The ritual stopped because: tests-pass.

Steps:

- kept: update dependencies within their ranges (score 54 -> 59)
- discarded: apply non-breaking security fixes (no changes)
- kept: rewrite removed Node APIs (rule-based, no model) (util.isDate x1 in 1 file)

## Verification

- All 784 checked calls gave the same result as the original (both run on Node 24). No export was removed.

- Original code ran on: Node 24. Revived code ran on: Node 24.
- Functions compared: 7. Calls checked: 784. Calls with the same result: 784.
- Seed: 587998316. The same seed generates the same inputs.

## Remaining problems

- Known vulnerabilities remain: 0 critical, 10 high, 0 moderate, 3 low.
- 3 dependencies are still outdated.

## What this does not prove

Verification calls exported functions with up to 3 arguments and compares results for generated inputs (primitives, special numbers, arrays and plain objects). Classes, functions with more arguments, callbacks, streams and stateful behavior are not exercised. A passing check is evidence, not a proof. Read the patch before you use it.
