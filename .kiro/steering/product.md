# Reap: product steering (the Verify engine was first called Necromancer)

Necromancer revives abandoned open-source JavaScript/TypeScript libraries. The user pastes a GitHub repo URL. Necromancer runs a "ritual" that gets the test suite green again, updates dependencies, and proves the public API still behaves the same.

## Hackathon context
- Event: Kiroween 2026. Category: Resurrection. Solo builder.
- Deadline: 4 Dec 2026, 2:00 PM PT (5 Dec, 3:30 AM IST).
- All code must be written new after 30 Oct 2026. Do not reuse code from earlier projects.
- Judging (20% each): Potential Impact, Technological Implementation (depth of Kiro use), Design, Innovation/Idea, Presentation (3-minute demo video).
- The repo must be public on GitHub with `.kiro/` committed (never in `.gitignore`) and an open-source LICENSE file.

## Scope rules
- Support only npm projects that have an existing test script. Reject everything else with a clear message.
- The revival never pushes to the original repo. It writes to a fork or a patch bundle.
- Every claim in the Resurrection Report must come from a measured command result, never from model output alone.

## Vocabulary (use these terms consistently)
- Autopsy: baseline scan of the dead repo.
- Ritual: the automated fix loop.
- Vitality score: 0 to 100 score computed before and after the ritual.
- Verification: behavior-equivalence check of exported APIs, old vs new.
- Resurrection Report: final markdown report.
- Watch: the weekly comparison of scans in `reap-watch/`, written by Kiro Crew. It follows the same honesty rule: say what was checked and what was not, and never call a repository clean.

## Design tone
Dark, gothic, readable. Tombstone becomes a living card when revival succeeds. Spooky styling must never reduce contrast or readability (WCAG AA minimum).
