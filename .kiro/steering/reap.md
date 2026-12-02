---
inclusion: fileMatch
fileMatchPattern: "web/src/analyzer/**"
---
# Reap: analyzer rules

The analyzer in `web/src/analyzer` runs in the browser, in the Reap CLI and in the MCP server. Keep it that way.

- Pure and portable: no DOM, no Node-only imports (`fs`, `path`, `child_process`). Network access goes through an injected `fetch`. File access goes through a `RepoSnapshot`.
- It reads text. It never runs, imports or evaluates code from the repository it analyzes.
- Be honest about what is an estimate. Unused files are "probably unused". The age of a comment is the age of its file. A dependency version guessed from a range in `package.json` says so. Limits that were hit go into `ScanResult.notes`.
- Anything that goes into a command the user may copy (`git rm`, `npm uninstall`, `git blame`) must go through `shellQuote` or a validated package name. Text taken from a repository is untrusted.
- A new rule needs a property-based test next to the example tests, and a case on a repository with several packages (a monorepo), because that is where the first version was wrong.
- The Revive rules live in `shared/src/codemod.ts` and are shared with the Necromancer worker. Never edit test files, `.d.ts` files or lockfiles. In TypeScript a rewrite must keep the type narrowing of the original (check with the real compiler, as the tests do).
