# Tasks: Necromancer

Deadline: 4 Dec 2026, 2:00 PM PT (5 Dec, 3:30 AM IST). Today is Day 1 (27 Nov).

## Day 1 (27 Nov): foundation
- [x] 1. Repo setup: npm workspaces (`web`, `worker`, `shared`), `.gitignore` (never ignore `.kiro`), MIT LICENSE, README stub. _Req: all_
- [x] 2. Shared types (`RitualEvent`, `VitalityScore`, `VerificationResult`). _Req: R2, R4, R5_
- [x] 3. Vitality score as a pure function with property-based tests (monotonic in passed tests, bounded 0 to 100). _Req: R2.4_
- [x] 4. Patch guard: reject any patch touching test files, with property-based tests. _Req: R3.4_
- [x] 5. Scaffold Next.js app in `web/`.

## Day 2 (28 Nov): sandbox and autopsy
- [x] 6. Docker images: `necromancer-node` (Node 24, git) and `necromancer-agent` (adds Kiro CLI). _Req: R7_
- [x] 7. `sandbox/docker.ts` with resource limits, timeouts, no-network mode, cleanup. _Req: R7.1, R7.4_
- [x] 8. URL validation, clone with size cap, `package.json` and test script checks. _Req: R1_
- [x] 9. Autopsy: install, run tests, parse test results (TAP or JSON reporter fallback to exit code), `npm audit`, `npm outdated`. _Req: R2_

## Day 3 (29 Nov): ritual
- [x] 10. `ModelEngine` interface and `KiroCliEngine` (headless, `stream-json`, file tools only). _Req: R3_
- [x] 11. Deterministic dependency update step. _Req: R3.1_
- [x] 12. Iteration loop with budget, best-state tracking and revert. _Req: R3.2, R3.3_
- [x] 13. Fixture repo with a known bug; end-to-end ritual test. _Req: R3_

## Day 4 (30 Nov): verification
- [x] 14. Export extraction and diff (pure functions with tests). _Req: R4.1_
- [x] 15. fast-check differential runner in verify box. _Req: R4.2, R4.4_
- [x] 16. Safe/unsafe decision and evidence. _Req: R4.3_
- [x] 16b. Correction loop: send verification evidence back to the engine, re-test, re-verify with the same seed, roll back rounds that do not help. _Req: R4.7_

## Day 5 (1 Dec): UI
- [x] 17. Worker HTTP API, SSE stream, rate limit, shared secret, pipeline and report builder. _Req: R1.4, R5.1, R5.2, R7.3, R7.4_
- [x] 17b. OpenAI-compatible engine with confined file tools, for use when no paid Kiro API key is available. _Req: R3, R7_
- [x] 17c. Rule-based codemod for removed Node APIs, no-model mode, and the `modernize-node-apis` Agent Skill with a bundled script. _Req: R3.1, R3.4_
- [x] 17d. `necromancer` Agent Skill with a bundled script (`autopsy`, `modernize`, `verify`, `report`) and a `LocalRunner`, so any LLM agent can run the ritual without a key or Docker. _Req: R3, R4, R5_
- [x] 18. Landing page, bundled sample, ritual page, SSE client. The sample is a real run of the bundled dead-lib fixture, so it needs no GitHub URL. _Req: R6.4_
- [x] 19. Tombstone to living-card animation, vitality gauge, ritual log. _Req: R6.1, R6.2_
- [x] 20. Report view and patch download. Pushing to a fork (R5.3) is left out. _Req: R5.1, R5.2, R5.4_
- [x] 21. Apply for free Kiro credits before 1 Dec 12:00 PM PT. (Done by the owner.)

## Day 6 (2 Dec): deploy and harden
- [ ] 22. Deploy worker to VPS, web to Vercel, environment secrets. _Req: R7.3_
- [ ] 23. Pre-vet 3 sample repos; cache results as fallback.
- [x] 24. Accessibility pass: palette contrast tests, rendered text measured pixel by pixel, keyboard order, reduced motion. _Req: R6.3_

## Day 7 (3 Dec): submission
- [ ] 25. README with Kiro usage write-up (specs, hooks, steering, MCP, PBT).
- [ ] 26. Record 3-minute demo video (under 3:00), upload to YouTube.
- [ ] 27. Prepare judge credentials (none needed if public) and submission form draft.

## Day 8 (4 Dec): buffer
- [ ] 28. Final checks and submit before 2:00 PM PT. Do not wait for the last hour.
