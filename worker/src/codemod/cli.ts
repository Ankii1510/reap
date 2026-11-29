import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { applyCodemod, summarizeCodemod } from './apply';

const USAGE = `Usage: node modernize.mjs <directory> [--dry-run] [--json]

Rewrites Node.js APIs that newer Node versions removed or deprecated into equivalent code:
  util.isString, isNumber, isBoolean, isNull, isNullOrUndefined, isUndefined, isFunction, isObject,
  isPrimitive, isRegExp, isDate, isError, isBuffer, isSymbol (also through require('sys'))
  fs.F_OK, fs.R_OK, fs.W_OK, fs.X_OK (deprecated in Node 24, undefined in Node 25)

Test files, node_modules, .git and symlinks are never touched.
  --dry-run  show what would change without writing any file
  --json     print the result as JSON`;

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const dirs = args.filter((a) => !a.startsWith('--'));
const known = new Set(['--dry-run', '--json', '--help']);

if (flags.has('--help') || dirs.length !== 1 || [...flags].some((f) => !known.has(f))) {
  console.error(USAGE);
  process.exit(flags.has('--help') ? 0 : 2);
}

const dir = resolve(dirs[0] as string);
try {
  if (!statSync(dir).isDirectory()) throw new Error('not a directory');
} catch {
  console.error(`Not a directory: ${dir}`);
  process.exit(2);
}

const dryRun = flags.has('--dry-run');
const result = applyCodemod(dir, { dryRun });

if (flags.has('--json')) {
  console.log(JSON.stringify({ dryRun, ...result, summary: summarizeCodemod(result) }, null, 2));
} else {
  console.log(`${dryRun ? 'Would rewrite' : 'Rewrote'}: ${summarizeCodemod(result)}`);
  for (const f of result.files) {
    console.log(`  ${f.path}: ${Object.entries(f.changes).map(([k, n]) => `${k} x${n}`).join(', ')}`);
  }
  for (const s of result.skipped) console.log(`  left alone: ${s.path} (${s.reason})`);
  if (result.truncated) console.log('  stopped early: too many files');
  console.log(`Scanned ${result.scanned} source files.`);
}
