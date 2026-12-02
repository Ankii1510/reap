# Install Reap for a coding agent

This page is written for a coding agent. A person can give an agent its address and say: "Read this page and follow it."

Address: https://raw.githubusercontent.com/Ankii1510/reap/main/docs/INSTALL_FOR_AGENTS.md

Reap finds the dead weight in a JavaScript or TypeScript project (unused files, vulnerable dependencies, files over 400 lines, old TODO comments), fixes Node.js APIs that newer versions removed, and can check that a revived library still behaves the same. It needs no API key and no Docker.

## What you need
- A shell that you can run commands in. A chat that cannot run commands cannot use the skills (use the web app instead, see the end).
- Node.js 18 or newer: `node --version`.
- `git`, and network access for the install and for the vulnerability check.

## 1. Install the skills into the current project
Run this in the project folder. Choose the agent you are when it asks, or pass it (`--agent kiro-cli` was tested):

```sh
npx skills add Ankii1510/reap --skill reap --agent kiro-cli -y
```

This copies the skill into the project (for Kiro, `.kiro/skills/reap`). Use `--skill reap-verify` for the verification skill and `--skill modernize-node-apis` for only the Node.js API rewrite. Run `npx skills add Ankii1510/reap` without `--skill` to pick from a list.

If `npx skills` is not available, copy the folder by hand:

```sh
git clone --depth 1 https://github.com/Ankii1510/reap /tmp/reap-src
mkdir -p .kiro/skills && cp -R /tmp/reap-src/.kiro/skills/reap .kiro/skills/reap
```

(Use your agent's skills folder instead of `.kiro/skills` if it has another one, for example `.claude/skills` or `.agents/skills`.)

## 2. Check that it works
```sh
node .kiro/skills/reap/scripts/reap.mjs --help
node .kiro/skills/reap/scripts/reap.mjs scan . --offline --summary
```
The first prints the usage. The second prints a line such as `2 tombstones, 0 zombies, 0 haunted houses, 0 ghosts.`

## 3. Use it
Read `.kiro/skills/reap/SKILL.md` and follow it. In short:
- `reap scan .` lists the findings. Each has a command. Do not run `git rm` or `npm uninstall` unless the user agrees to that item. Unused files are estimates, so read a file before suggesting its removal.
- `reap revive . --check` says whether a removed Node.js API is used. `reap revive .` prints a patch and writes nothing. Show the patch to the user before `--apply`.
- A revive patch is rule-based and was not executed. For proof that behavior is unchanged, use the `reap-verify` skill. It runs the repository's tests and code on this machine without a sandbox, so use it only on code the user would run themselves.
- Report only numbers and file names that the script printed.

## Optional: MCP server
For an agent that speaks MCP, one file gives it the tools `reap_scan`, `reap_revive` and `reap_checklist`:

```sh
git clone --depth 1 https://github.com/Ankii1510/reap /tmp/reap-src
```
Then add this to the agent's MCP configuration, with the real path:
```json
{ "mcpServers": { "reap": { "command": "node", "args": ["/tmp/reap-src/plugins/reap/bin/reap-mcp.mjs"] } } }
```

## Optional: plugins
- Kiro: Powers panel, Add Custom Power, Import power from GitHub, `https://github.com/Ankii1510/reap`.
- Claude Code: `/plugin marketplace add Ankii1510/reap`, then `/plugin install reap@reap-marketplace`.

## Without a shell
Open the web app, paste a public GitHub repository, and read the map. It runs in the browser. It does the scan and the revive patch, but it cannot run tests, so it cannot verify.
