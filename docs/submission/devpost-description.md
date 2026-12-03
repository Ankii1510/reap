# Devpost text (paste into the submission form)

**Project name:** Reap
**Category:** Resurrection
**Bonus prize entry:** Best Kiro Crew App. The app is Reap Watch, in the `reap-watch/` folder of the same repository (https://github.com/Ankii1510/reap/tree/main/reap-watch). Reap itself (Scan, Revive, Verify) was built in the Kiro IDE, not with Crew.
**One line:** Find what is dead in a repository (JavaScript, TypeScript, Python, Ruby, Go, Rust, Java and more), draw it as a graveyard, and bring removed Node.js APIs back to life with a patch you can check.

## Inspiration
Every old project is a small graveyard. Files nobody imports, packages with known holes, 900-line files, TODOs from 2019. And the abandoned npm libraries that stopped working when Node.js removed `util.isString`. We wanted one place that shows the dead weight, and a way to revive what is worth keeping that does not ask you to trust a model.

## What it does
**Reap** scans any public GitHub repository, in the browser, with no server and no key. Unused files become tombstones, vulnerable dependencies become zombies, files over 400 lines become haunted houses, and old TODO, FIXME and HACK comments become ghosts. Click one to see why it was flagged and copy the command that deals with it (`git rm`, `npm uninstall`). Export it all as a Markdown checklist.
**Revive** rewrites Node.js APIs that newer versions removed (`util.isString`, `fs.F_OK` and friends) by parsing the code (JavaScript, TypeScript, TSX and JSX), never touching tests, keeping TypeScript type narrowing, and gives a `git apply` patch. It says plainly that the patch was not executed.
**Verify** is the proof step. It revives an abandoned npm library, then runs the original and the revived code on the same generated inputs and reports `VERIFIED`, `UNSAFE` or `INCONCLUSIVE`, with every number taken from a measurement. It runs in Docker sandboxes with no network, or as an agent skill on your own machine.
Everything also works inside Kiro and other agents: four skills, an MCP server with three tools, hooks, and a plugin (a Kiro power in the Agent Plugins format, which also installs in Claude Code).

## How we built it
In the Kiro IDE, spec first for the engine and the Kiro tools, with steering for the rules we never wanted to break (every claim comes from a measured command, tests are never edited, spooky styling keeps WCAG AA contrast). Next.js and React for the app, an `acorn`-based codemod shared by the browser and the worker, the GitHub REST API and OSV.dev for data, Docker for sandboxes. Property-based tests (fast-check) cover the parts that are easy to get subtly wrong: import extraction, reachability, shell quoting and the unified diff, which is checked against the real `git apply`.
Details: `docs/KIRO_USAGE.md` in the repository.

## Challenges
- Finding unused files without running code. The first version flagged 26 live files in our own monorepo. Entry points and path aliases are now read per package, and a test keeps it that way.
- A diff generator that `git apply` really accepts. A property test found the case we had missed (a line that gains a final line break).
- Being honest. A browser cannot run a repository, so Revive says "not executed" and points to Verify for proof.

## Reap Watch, built with Kiro Crew
Old projects get older every week, so Reap also **watches**. Reap Watch scans a list of repositories each week, compares with the last scan, and reports what is new and what got fixed. It is a command line tool, a skill, and a Kiro Crew **app** (a dashboard page, a backend, an agent that names the one thing to fix first, and two weekly jobs). Kiro Crew wrote it from two spec files: about 19 minutes and 27 credits in total, 57 tests. Running the finished app found two bugs that Crew's own run missed (a sandbox rule that stopped the weekly job from writing its digest, and a macOS path quirk in a test), and we fixed them. Reap itself (Scan, Revive, Verify) was built in the Kiro IDE. The `kirocrew app install <git URL>` command on the home page was run on 3 December 2026 against this repository (it installed version 0.1.2, with its icon and built UI); the app starts disabled and is enabled from the Crew dashboard. It is not in Crew's official App Store registry.
## Accomplishments
A map that is fun to click and still readable (contrast is tested), one analyzer that gives the same answer in the browser, the CLI and the MCP server, and a verification step that can say "unsafe".

## What we learned
Writing the requirement first ("never write outside the folder") produced the hostile-path tests before the code existed. Steering that turns into a failing test, such as the contrast rule, is worth far more than steering that is only a reminder.

## What's next
Per-line comment age, more removed-API rules, a hosted Verify worker, a listing for Reap Watch in the Kiro Crew App Store, and trying the plugin in more agents.

## Built with
TypeScript, Next.js, React, Tailwind CSS, acorn, Babel parser, Docker, GitHub REST API, OSV.dev, Model Context Protocol, fast-check, Vitest, Kiro IDE, Kiro Crew, Python

## Links
- Live app: https://reap-web-live.vercel.app
- Code: https://github.com/Ankii1510/reap
- Video: (YouTube link, added when uploaded)

## Notes for judges (do not need a login)
Open `/reap`, click `haunted-express`, click a zombie, scroll to Revive. Or paste any public repository URL. Verify needs Docker or your own machine, so the home page explains how to run it with the skill, and links a finished public GitHub Actions run: https://github.com/Ankii1510/reap/actions/runs/46922496615.
To try Reap Watch: `npx skills add Ankii1510/reap --skill reap-watch --agent kiro-cli -y` and ask the agent to watch `psf/requests`. In Kiro Crew: `kirocrew app install https://github.com/Ankii1510/reap.git --ref main --subdirectory reap-watch/crew-app/reap-watch`, then enable it in Apps, Library. The home page of the live app shows both commands.
