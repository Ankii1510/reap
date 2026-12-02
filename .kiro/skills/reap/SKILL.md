---
name: reap
description: Find the dead weight in a project (JavaScript, TypeScript, Python, Ruby, Go, Rust, Java and more) and fix removed Node.js APIs. Use when asked to find unused files or dead code, check dependencies for known vulnerabilities, find files that are too long, list old TODO, FIXME or HACK comments, make a cleanup checklist, or fix "util.isString is not a function" and other APIs that newer Node.js versions removed. Needs no API key and no Docker. Reads files only and never runs the project's code.
license: MIT
compatibility: Needs Node.js 18 or newer. Reads the folder you give it. The vulnerability check asks OSV.dev over the network and is skipped with --offline. File age comes from git history when the folder is a git repository.
metadata:
  author: reap
  version: "1.0"
---
# Reap: find what is dead in a project

`scripts/reap.mjs` does all the measuring. **Every number and file name you tell the user must come from its output, never from your own estimate.** Below, `R` stands for `node .kiro/skills/reap/scripts/reap.mjs`. Run `R --help` for all options.

## Scan
1. `R scan . --offline` for a quick look, or `R scan .` to also check dependencies against OSV.dev. Add `--json` when you need to read the findings yourself, or `--summary` for one line.
2. It reports four kinds of findings:
   - **Unused files**: no entry point, test or config file reaches the file through imports. These are estimates. Files loaded by a computed name, by a tool the scanner does not know, or by another repository can look unused when they are not. Say so, and read the file before you recommend deleting it.
   - **Vulnerable dependencies**: a version with a known advisory in OSV.dev. When there is no lockfile the version is guessed from the range in `package.json`. Say so.
   - **Oversized files**: more than 400 lines. Test files are not counted.
   - **Old TODO, FIXME and HACK comments**: in files that have not changed for a year. The age is the file's last commit, not the line's.
3. Each finding comes with a command (`git rm -- <file>`, `npm uninstall <name>`, `git blame -L ...`). Show the commands. Do not run a `git rm` or an `npm uninstall` unless the user agrees to that item.
4. `R checklist .` writes the same findings as a Markdown checklist. Offer to save it as `CLEANUP.md`.

## Revive removed Node.js APIs
1. `R revive . --check` prints one line and exits 1 when something needs fixing, 0 when not.
2. `R revive .` prints a unified diff and writes nothing. **Show the diff to the user before you apply it.**
3. `R revive . --apply` writes the files that the diff names. Then run the project's tests yourself.
4. It rewrites `util.isString` and the other removed `util.is*` helpers, and `fs.F_OK` and its siblings, by parsing the code. It reads JavaScript, JSX, TypeScript and TSX, keeps TypeScript type narrowing, and never touches test files or `.d.ts` files. A file that cannot be parsed is listed as left alone.
5. This is **a rule-based patch that was not executed**. It is not proof that behavior is unchanged. When the user needs proof, use the `reap-verify` skill, which runs the tests and compares the old and new code on the same inputs.

## What you must not do
- Do not delete a file only because it is listed as unused.
- Do not edit test files, fixtures or lockfiles by hand to make a result look better.
- Do not say a vulnerability is fixed. Run the scan again and report what it prints.
- Do not apply the patch before the user has seen it.
