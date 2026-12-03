# Reap

Reap finds the dead weight in a JavaScript or TypeScript project, fixes Node.js APIs that newer versions removed, and can check that a revived library still behaves the same. It reads files. It does not run the project's code, except in `reap-verify`, which says so.

## What it gives you
- **Scan** (`reap` skill, MCP tools `reap_scan` and `reap_checklist`): unused files, dependencies with known advisories, files over 400 lines, and old TODO, FIXME and HACK comments, each with a command.
- **Revive** (`reap` skill, MCP tool `reap_revive`): a patch for removed Node.js APIs such as `util.isString` and `fs.F_OK`, in JavaScript, JSX, TypeScript and TSX. A dry run unless you ask to apply it. It is a rule-based patch that was not executed.
- **Verify** (`reap-verify` skill): revives an abandoned npm library and compares the original with the revived code on the same generated inputs. It ends with `VERIFIED`, `UNSAFE` or `INCONCLUSIVE`.
- `modernize-node-apis`: only the rewrite of removed Node.js APIs, for agents that do not need the rest.
- `reap-watch`: watch a list of repositories, compare with the last scan, and say what is new and what to fix first.

## Where to start
Ask for what you want in plain words: "find dead code in this project", "fix the removed Node APIs", "revive this library and prove nothing changed". Unused-file results are estimates, so read a file before deleting it.
