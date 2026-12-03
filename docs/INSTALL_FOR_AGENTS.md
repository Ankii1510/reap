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

This copies the skill into the project (for Kiro, `.kiro/skills/reap`). Use `--skill reap-verify` for the verification skill `--skill modernize-node-apis` for only the Node.js API rewrite, and `--skill reap-watch` to watch a list of repositories every week. Run `npx skills add Ankii1510/reap` without `--skill` to pick from a list.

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

## Optional: MCP server (for desktop apps and any MCP client)
One file gives the app the tools `reap_scan`, `reap_revive` and `reap_checklist`. They read folders on this computer. It needs only Node.js 18 or newer.

```sh
mkdir -p "$HOME/.reap" && curl -fsSL -o "$HOME/.reap/reap-mcp.mjs" https://raw.githubusercontent.com/Ankii1510/reap/main/web/public/downloads/reap-mcp.mjs
```

Then register `node` with the argument `<your home folder>/.reap/reap-mcp.mjs` (a full path, not `~`):
- **Claude desktop app:** Settings, Developer, Edit Config. Add under `mcpServers`: `"reap": { "command": "node", "args": ["/full/path/.reap/reap-mcp.mjs"] }`. Restart the app.
- **Codex app, ChatGPT desktop app, Codex CLI:** `codex mcp add reap -- node /full/path/.reap/reap-mcp.mjs`, or Settings, MCP servers, Add server, STDIO. They share `~/.codex/config.toml` (`[mcp_servers.reap]` with `command` and `args`).
- **Cursor and others:** the same `mcpServers` JSON in the app's MCP settings.
- **ChatGPT in the browser** cannot use it. It only connects to public HTTPS servers.

These steps follow each app's public documentation. If a menu differs on your screen, trust the app.

## Optional: plugins
- Kiro: Powers panel, Add Custom Power, Import power from GitHub, `https://github.com/Ankii1510/reap`.
- Claude Code: `/plugin marketplace add Ankii1510/reap`, then `/plugin install reap@reap-marketplace`.
- Claude desktop app, skills: Customize, Skills, upload `reap-skill.zip` (from the web app's Install page, or `web/public/downloads/` in the repository). In the app chat a skill usually runs in Claude's own environment and cannot see your folders, so use the MCP server for local projects.

## Without a shell or an MCP client
Open the web app, paste a public GitHub repository, and read the map. It runs in the browser. It does the scan and the revive patch, but it cannot run tests, so it cannot verify. The same steps with copy buttons are on the web app's Install page (`/install`).
