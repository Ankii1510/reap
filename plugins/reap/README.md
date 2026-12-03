# Reap plugin

One folder that works as a Kiro power (Agent Plugins format) and as a Claude Code plugin, and that other agents can use through the portable pieces inside it.

| Piece | Where | Used by |
| --- | --- | --- |
| Skills `reap`, `reap-verify`, `modernize-node-apis`, `reap-watch` | `skills/` | Any agent that reads `SKILL.md` and can run a shell (Kiro, Claude Code, Codex, Cursor, Gemini CLI and others) |
| MCP server with `reap_scan`, `reap_revive`, `reap_checklist` | `bin/reap-mcp.mjs`, one file, needs only Node.js 18 or newer | Any MCP client |
| Kiro manifest, MCP config and notes | `plugin.json`, `mcp.json`, `dev.kiro/` | Kiro |
| Claude Code manifest and MCP config | `.claude-plugin/plugin.json`, `.mcp.json` (and `/.claude-plugin/marketplace.json` at the repository root) | Claude Code |

Nothing here needs an API key or Docker. The folder is generated: run `npm run skill:build` in the repository to refresh it. A test fails when it is out of date.

## Install

**Kiro.** Open the Powers panel, choose Add Custom Power, then Import power from GitHub and give `https://github.com/Ankii1510/reap`, or Import from a folder and pick this folder. Say "find dead code in this project" to activate it.

**Claude Code.**
```
/plugin marketplace add Ankii1510/reap
/plugin install reap@reap-marketplace
```

**Any other agent that supports Agent Skills.** Run `npx skills add Ankii1510/reap`, or copy the folders in `skills/` into the agent's skills folder (for example `.kiro/skills/`, `.claude/skills/` or `.agents/skills/`).

**Desktop apps (Claude, Codex, ChatGPT desktop) and any MCP client.** Download `reap-mcp.mjs` (it is `bin/reap-mcp.mjs` here, and a download on the web app's `/install` page), then add this to the app's MCP configuration, with the real path. Codex and the ChatGPT desktop app: `codex mcp add reap -- node /absolute/path/to/reap-mcp.mjs`:
```json
{ "mcpServers": { "reap": { "command": "node", "args": ["/absolute/path/to/plugins/reap/bin/reap-mcp.mjs"] } } }
```

## What was checked, and what was not
- The bundled MCP server was started from a copy of this folder outside the repository and answered over a real stdio connection (a test does this).
- The manifests are checked by tests for the required fields and for the paths they name.
- **Not checked:** importing this folder inside the Kiro IDE, and installing it in Claude Code. The Agent Plugins specification names `${PLUGIN_ROOT}` for the plugin folder, but hosts differ in whether they fill it in. If a host does not, use the manual MCP config above.
