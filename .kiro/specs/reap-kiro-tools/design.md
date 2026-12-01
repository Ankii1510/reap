# Design: Reap for Kiro

## Shape
One new workspace package, `reap/`, holds everything that reads a local folder. It imports the analyzer from `web/src/analyzer` by relative path, so there is one set of rules. The skill bundle and the MCP server are thin layers over the same functions.

```
web/src/analyzer        (pure analysis, from R2.1)
        ^
reap/src/local.ts       folder -> RepoSnapshot      (R1)
reap/src/run.ts         scan(), revive(), checklist() as plain functions
reap/src/cli.ts         argument parsing, exit codes (R3.4)
reap/src/mcp.ts         MCP tools over run.ts       (R5)
.kiro/skills/reap/      SKILL.md + bundled cli.mjs  (R4)
.kiro/hooks/*.json      hooks calling the bundled cli (R6)
.kiro/settings/mcp.json starts reap/src/mcp.ts      (R5.4)
```

## Local snapshot (R1)
- File list: `git ls-files` when `.git` exists, otherwise a walk that skips `node_modules`, `.git`, `dist`, `build`, `.next`, `coverage`.
- Source files over 300 KB or beyond 1,500 files are left unread and counted in `skippedFiles`.
- `lastChanged(path)`: `git log -1 --format=%cI -- <path>`, run with `execFile` and an argument array (no shell). Returns null outside git.
- Reading is `readFile` only. No code from the folder is imported or executed.

## Functions (R2, R3)
- `scan(folder, { offline })` returns the analyzer's `ScanResult`. With `offline` the OSV call is replaced by a fetch that always rejects, and a note says the check was skipped.
- `revive(folder)` returns the analyzer's patch result. `applyRevive` writes only `result.files`, each path checked to stay inside the folder (no `..`, no absolute path, no symlink escape).
- `checklist(folder)` returns the Markdown from `toChecklist`.

## CLI (R3, R4)
`reap scan <dir> [--json] [--offline]`, `reap revive <dir> [--apply] [--check]`, `reap checklist <dir>`. Exit codes: 0 fine, 1 `--check` found something, 2 bad input.

## MCP server (R5)
Built on `@modelcontextprotocol/sdk` with zod schemas. stdio transport. Every handler is wrapped so an exception becomes `{ isError: true }` with a message.

## Hooks (R6)
- `PostFileSave` on `\.(js|cjs|mjs)$`: runs `node .kiro/skills/reap/scripts/reap.mjs revive . --check`.
- `PostTaskExec`: runs `scan . --offline --summary`.
- `PreToolUse` on write tools: an agent hook with a fixed reminder prompt.

## Risks
- A path argument could escape the folder. Mitigation: resolve and compare with the folder's real path before any write, tested with hostile names.
- The bundled script can drift from its source. Mitigation: a test rebuilds it and compares.
- The save hook runs often. Mitigation: revive only parses files that contain a hint word, and `--check` writes nothing.
