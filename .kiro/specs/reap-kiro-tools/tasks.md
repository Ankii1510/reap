# Tasks: Reap for Kiro

- [x] 1. `reap/` workspace and `local.ts` (folder to snapshot, git-aware, no code execution), with tests on a temp folder with and without git. _Req: R1_
- [x] 2. `run.ts`: `scan`, `revive`, `applyRevive`, `checklist`. Path-escape guard with property-based tests on hostile names. _Req: R2, R3_
- [x] 3. `cli.ts` with exit codes and `--check`, `--apply`, `--offline`, `--json`. Tests that run the real CLI. _Req: R3_
- [x] 4. Bundle the CLI into `.kiro/skills/reap/scripts/reap.mjs`, write `SKILL.md`, add a staleness test. _Req: R4_
- [x] 5. `mcp.ts` with three tools. Test over a real stdio connection with the SDK client. _Req: R5_
- [x] 6. `.kiro/settings/mcp.json` and three hooks in `.kiro/hooks`. _Req: R5.4, R6_
- [x] 7. README section and Kiro usage write-up. _Req: all_
- [x] 8. Plugin in `plugins/reap/` (Kiro power in the Agent Plugins format, Claude Code plugin, bundled MCP server) with tests. _Written after the code, not before it. Importing it in the Kiro IDE is not checked._
- [x] 9. TypeScript, TSX and JSX in Revive: Babel parser, ES imports, type-narrowing for `isError` and bare references, unused-import removal, compiler-checked tests, a Node 22 differential test, and a corpus run over about 4,600 real files. _Req: R3.6, R3.7. Written after the first release, not before it._
