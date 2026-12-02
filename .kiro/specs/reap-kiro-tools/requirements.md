# Requirements: Reap for Kiro (CLI, skill, MCP server, hooks)

## Introduction
Reap is also available inside Kiro. The same analyzer that draws the graveyard in the browser runs on a local folder, and is offered in four ways: a command line tool, an agent skill, an MCP server and two hooks. This spec was written before the code.

## Glossary
- **Analyzer**: the code in `web/src/analyzer`. It finds unused files, vulnerable dependencies, oversized files and old TODO, FIXME and HACK comments, and builds the Revive patch.
- **Local snapshot**: the analyzer's input built from a folder on disk instead of from GitHub.
- **Revive patch**: a unified diff that rewrites Node.js APIs removed in newer Node versions. It is never applied unless the caller asks.

## Requirements

### R1: Scan a local folder
**User story:** As a developer, I want to scan the project I have open, so that I see its clutter without pushing it to GitHub.
Acceptance criteria:
1. WHEN given a folder, THE tool SHALL build a local snapshot from the files git tracks, or from a directory walk when the folder is not a git repository.
2. THE tool SHALL skip `node_modules`, build output and files larger than 300 KB, and SHALL report how many files it skipped.
3. THE tool SHALL give the age of a file from the date of its last git commit, and SHALL NOT look up any file age over the network.
4. IF the folder does not exist or is not a directory, THEN THE tool SHALL fail with a message that names the folder.
5. THE tool SHALL read files only. It SHALL NOT run code from the scanned folder.

### R2: Same results as the web app
**User story:** As a judge or a developer, I want the CLI and the web app to agree, so that I can trust both.
Acceptance criteria:
1. THE tool SHALL use the analyzer from `web/src/analyzer` and SHALL NOT keep a second copy of its rules.
2. WHEN given the same files, THE tool and the web app SHALL report the same findings.
3. WHERE the vulnerability check is on, THE tool SHALL ask OSV.dev, and IF OSV.dev cannot be reached, THEN THE tool SHALL say so in its notes and still list the other findings.
4. WHERE the user passes `--offline`, THE tool SHALL make no network request.

### R3: Revive patch
**User story:** As a developer, I want a patch for removed Node.js APIs, so that I can review it and apply it myself.
Acceptance criteria:
1. WHEN revive runs, THE tool SHALL print a unified diff that `git apply` accepts.
2. THE tool SHALL NOT change test files, declaration files (`.d.ts`) or files outside the given folder.
3. THE tool SHALL write files only when the caller passes `--apply` (CLI) or `apply: true` (MCP), and SHALL write only the files named in the patch.
4. WHEN `--check` is given, THE tool SHALL write nothing, print one summary line, and exit with code 0 when nothing needs fixing and 1 when something does.
5. WHEN revive runs on its own output, THE tool SHALL find nothing more to change.
6. WHEN a file is JavaScript, JSX, TypeScript or TSX, THE tool SHALL read it, and the rewritten TypeScript SHALL compile under the TypeScript compiler wherever the original did, with the same type narrowing. _Added after the first release, when a TypeScript repository showed that the first version read only plain JavaScript._
7. IF a file cannot be parsed, THEN THE tool SHALL leave it unchanged and list it as left alone.

### R4: Agent skill
**User story:** As a user of any coding agent, I want a skill, so that my agent can use Reap without a server or a key.
Acceptance criteria:
1. THE skill SHALL be a folder `.kiro/skills/reap` with a `SKILL.md` and one bundled script that needs only Node.js 18 or newer.
2. THE `SKILL.md` SHALL tell the agent to report only numbers that the script printed, to show the patch before applying it, and never to edit test files.
3. A test SHALL fail when the bundled script is out of date with its source.

### R5: MCP server
**User story:** As a Kiro user, I want Reap as MCP tools, so that the agent can call it while it works.
Acceptance criteria:
1. THE server SHALL offer the tools `reap_scan`, `reap_revive` and `reap_checklist`, each with a typed input schema.
2. THE tools SHALL reject a path that is not an existing folder, and SHALL return errors as tool results instead of crashing the server.
3. THE `reap_revive` tool SHALL default to a dry run.
4. THE repository SHALL contain a workspace MCP config at `.kiro/settings/mcp.json` that starts the server.

### R6: Hooks
**User story:** As a developer, I want Kiro to check for removed Node.js APIs while I work, so that they do not creep back in.
Acceptance criteria:
1. A hook SHALL run the revive check after a JavaScript file is saved and show its one-line summary.
2. A hook SHALL run a dead-code summary after a spec task finishes.
3. A hook SHALL remind the agent, before it writes a file, that test files must not be edited while reviving a library.
4. THE hooks SHALL be files in `.kiro/hooks` that are committed to the repository.
