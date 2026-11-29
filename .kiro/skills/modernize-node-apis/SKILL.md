---
name: modernize-node-apis
description: Fix old JavaScript libraries that crash on a newer Node.js because they call removed core APIs such as util.isString, util.isError or util.isObject, or that use the deprecated fs.F_OK constants. Use when tests or code fail with "util.isX is not a function", when Node prints the DEP0176 warning, or when reviving an abandoned npm package for Node 22, 24 or later. Rule-based and deterministic, needs no model, no network and no install.
license: MIT
compatibility: Needs Node.js 18 or newer to run the bundled script. No network access and no npm install.
metadata:
  author: necromancer
  version: "1.0"
---

# Modernize removed Node.js APIs

Old libraries often call helpers that Node removed. The script `scripts/modernize.mjs` rewrites them into equivalent plain JavaScript. It parses the code, edits only the exact calls it understands, and leaves everything else alone. It never runs the code it reads.

## When to use it

- A test run or stack trace shows `util.isString is not a function` (or another `util.is*`). The `util.is*` helpers exist in Node 22 and are gone in Node 24.
- Node prints the deprecation warning `DEP0176` for `fs.F_OK`, `fs.R_OK`, `fs.W_OK` or `fs.X_OK`. They still work in Node 24 and are `undefined` in Node 25.
- You are reviving an abandoned package so that it works on Node 22 or Node 24.

Do this step before you write any fix by hand. It is faster and more reliable than editing each call yourself.

## Steps

1. Run the tests first and note how many pass and fail.
2. Preview the change from the repository root:
   `node .kiro/skills/modernize-node-apis/scripts/modernize.mjs . --dry-run`
3. Apply it:
   `node .kiro/skills/modernize-node-apis/scripts/modernize.mjs .`
4. Run the tests again. The number that pass must not go down. If it does, undo the change with `git checkout -- .` and look at the files the script listed.
5. Read the diff (`git diff`). Each rewrite should look like the table below.

Add `--json` for machine-readable output. The script prints `left alone: <file> (<reason>)` for files it could not parse. Look at those by hand.

## What it rewrites

| Old call | Replacement |
| --- | --- |
| `util.isString(x)` | `typeof x === 'string'` |
| `util.isNumber(x)` | `typeof x === 'number'` |
| `util.isBoolean(x)` | `typeof x === 'boolean'` |
| `util.isSymbol(x)` | `typeof x === 'symbol'` |
| `util.isFunction(x)` | `typeof x === 'function'` |
| `util.isUndefined(x)` | `x === void 0` |
| `util.isNull(x)` | `x === null` |
| `util.isNullOrUndefined(x)` | `x == null` |
| `util.isObject(x)` | `x !== null && typeof x === 'object'` |
| `util.isPrimitive(x)` | `x === null \|\| (typeof x !== 'object' && typeof x !== 'function')` |
| `util.isError(x)` | `Object.prototype.toString.call(x) === '[object Error]' \|\| x instanceof Error` |
| `util.isRegExp(x)` | `require('util').types.isRegExp(x)` |
| `util.isDate(x)` | `require('util').types.isDate(x)` |
| `util.isBuffer(x)` | `Buffer.isBuffer(x)` |
| `fs.F_OK`, `fs.R_OK`, `fs.W_OK`, `fs.X_OK` | `fs.constants.F_OK` and so on |

It also handles `require('sys')`, `require('node:util')`, destructuring (`const { isString } = require('util')`), aliases, and bare references such as `list.filter(util.isString)`.

## What it deliberately leaves alone

- Test files (`test/`, `tests/`, `__tests__/`, `*.test.*`, `*.spec.*`), `node_modules`, `.git` and symlinks. Never edit tests to make them pass.
- A name such as `util` that the file defines itself, receives as a parameter, reassigns or patches. Only the real core module is rewritten.
- Calls whose argument would be evaluated twice and may have side effects, for example `util.isObject(next())`.
- Files that do not parse.

## Removed APIs it does not cover

Found by comparing the own property names of the core modules on Node 16, 22 and 24. Handle these by hand, and check each with a test.

- `util.log`, `util.getCallSite` (use `console.log` and `util.getCallSites`)
- `crypto.createCipher`, `crypto.createDecipher`, `crypto.Cipher`, `crypto.Decipher`, `crypto.DEFAULT_ENCODING`. The replacements `crypto.createCipheriv` and `crypto.createDecipheriv` need an explicit key and IV, so this is not a mechanical rewrite and changes the output. Ask before changing it.
- `tls.createSecurePair`, `tls.parseCertString`
- `timers.active`, `timers.enroll`, `timers.unenroll`
- `process.assert` (use `require('assert')`)

## Rules for the agent that uses this skill

- Make the smallest change. Do not reformat files or upgrade dependencies as part of this step.
- Do not edit test files. If a test itself calls a removed API, report it instead of changing it.
- After the script runs, the behavior of every rewritten call must stay the same. If you are unsure about one, revert that file and say so.
