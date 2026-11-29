# Requirements: Necromancer

## Introduction
Necromancer revives abandoned npm libraries. A user submits a GitHub repository URL. The system performs an autopsy, runs an automated fix ritual, verifies that the public API behaves the same, and produces a Resurrection Report with a before/after vitality score.

## Glossary
- **Target repo**: the abandoned repository submitted by the user.
- **Sandbox**: an isolated, network-restricted container where untrusted code from the target repo runs.
- **Vitality score**: integer 0 to 100 computed from test pass rate, count of known vulnerabilities, count of outdated dependencies, CI/Node-version compatibility, and days since last commit.
- **Public API**: symbols exported by the package entry point.

## Requirements

### R1: Submit a target repo
**User story:** As a developer, I want to paste a GitHub URL, so that I can start reviving a dead library.

Acceptance criteria:
1. WHEN the user submits a URL, THE system SHALL validate that it is a public GitHub repository URL.
2. IF the repo has no `package.json` or no `test` script, THEN THE system SHALL reject it and explain which requirement failed.
3. IF the repo is larger than 200 MB, THEN THE system SHALL reject it with a size message.
4. THE system SHALL limit each visitor to 3 rituals per hour.

### R2: Autopsy
**User story:** As a developer, I want a baseline of how dead the library is, so that I can see what the ritual improves.

Acceptance criteria:
1. WHEN a ritual starts, THE system SHALL clone the repo into the sandbox and record the last commit date and latest npm release date.
2. THE system SHALL run install and the test script on the original code and record pass, fail and error counts.
3. THE system SHALL run `npm audit` and `npm outdated` and record the counts by severity.
4. THE system SHALL compute and display the "before" vitality score.
5. IF install or tests time out after 5 minutes, THEN THE system SHALL record the timeout as a failure and continue.

### R3: Ritual (automated fix loop)
**User story:** As a developer, I want the system to repair the library, so that I don't have to.

Acceptance criteria:
1. THE system SHALL attempt fixes in this order: dependency updates, Node-version compatibility fixes, test-config fixes, source patches.
2. WHEN a failing test remains, THE system SHALL ask the model for a patch, apply it in the sandbox, and rerun the tests.
3. THE system SHALL stop after 8 iterations or 10 minutes, whichever comes first.
4. THE system SHALL NOT modify or delete test files to make them pass. IF a patch changes a test file, THEN THE system SHALL reject that patch.
5. THE system SHALL stream each step to the UI in real time.

### R4: Verification
**User story:** As a maintainer, I want proof that revival didn't break the API, so that I can trust the result.

Acceptance criteria:
1. THE system SHALL extract the list of exported symbols from the original and the revived package and report additions, removals, changes of type and changes of arity.
2. FOR each exported plain function with 0 to 3 parameters, THE system SHALL run seeded property-based differential tests that call the original and the revived function with the same generated inputs (primitives, special numbers, arrays and plain objects) and compare results, including error class and message.
3. THE system SHALL run both versions on the same Node.js version. IF the original does not work on the current Node.js because it uses removed APIs, THEN THE system SHALL use the newest older Node.js version on which it works as the baseline.
4. IF any removed export, change of type, or differing result is found, THEN THE system SHALL mark the revival "unsafe" and list the evidence (function, input, before, after).
5. IF there is no baseline or no function could be compared, THEN THE system SHALL mark the revival "inconclusive" and say why. It SHALL NOT mark it "verified".
6. THE system SHALL show the number of calls checked, the seed, the baseline runtime and the functions that were skipped, so the run can be reproduced.
7. IF verification marks the revival "unsafe", THEN THE system SHALL send the evidence (function, input, original result, current result) back to the model for up to 2 correction rounds, SHALL run the tests and verify again with the same seed after each round, and SHALL roll back any round that breaks tests, lowers the score, edits test files, or does not reduce the number of problems.

### R5: Resurrection Report
**User story:** As a developer, I want a shareable result, so that I can submit it upstream or use the fork.

Acceptance criteria:
1. WHEN the ritual finishes, THE system SHALL produce a markdown report with before/after vitality, list of changes, test results, verification result and remaining problems.
2. THE system SHALL offer a downloadable patch bundle.
3. WHERE the user has connected GitHub, THE system SHALL offer to open a pull request or push to a fork under the user's account.
4. THE system SHALL NOT write to the original repository.

### R6: Haunted UI
**User story:** As a viewer, I want a memorable, clear interface, so that the demo is easy to follow.

Acceptance criteria:
1. THE system SHALL show the target as a tombstone that animates into a living card when the finished ritual leaves the dependencies installable and every test passing (at least one test ran). The vitality score is shown next to it but does not decide this, because some of its parts cannot be improved by a revival (freshness depends on the last commit date) and a vulnerability in a dependency that the ritual may not change can keep a working library below any fixed score.
2. THE system SHALL show a live ritual log with step names using the glossary terms.
3. THE system SHALL meet WCAG AA contrast and be keyboard navigable.
4. THE system SHALL provide a "Try a sample" action with 3 pre-vetted dead repos so judges can run it without choosing one.

### R7: Safety and isolation
**User story:** As the operator, I want untrusted code contained, so that the host stays safe.

Acceptance criteria:
1. THE system SHALL run all target-repo code inside a sandbox with no access to host secrets and with CPU, memory and time limits.
2. THE system SHALL run target-repo code (tests, verification) only in containers with no network access. Dependency installation SHALL run with install scripts disabled, and the model-facing container SHALL have no tool that executes repo code.
3. THE system SHALL never log or return API keys or tokens.
4. THE system SHALL delete the sandbox and cloned files when the ritual ends.

## Out of scope for the hackathon
- Languages other than JavaScript/TypeScript.
- Private repositories.
- Monorepos.
- Kiro Crew app packaging (stretch goal only).
