// Runs the codemod on real-world files and reports how it behaves. Nothing is written to disk.
// Usage: npx tsx worker/scripts/codemod-scan.ts <directory>
import { readdirSync, readFileSync, lstatSync } from 'node:fs';
import { extname, join } from 'node:path';
import { parse } from 'acorn';
import { transformSource } from '../src/codemod/transform';

const root = process.argv[2];
if (!root) {
  console.error('Give a directory to scan.');
  process.exit(2);
}

const HINT = /\b(isBoolean|isNull|isNullOrUndefined|isNumber|isString|isSymbol|isUndefined|isFunction|isObject|isPrimitive|isRegExp|isDate|isError|isBuffer|F_OK|R_OK|W_OK|X_OK)\b/;
const stats = { files: 0, candidates: 0, changed: 0, unchanged: 0, skipped: 0, brokenOutput: 0, notIdempotent: 0, replacements: 0 };
const rules: Record<string, number> = {};
const broken: string[] = [];
const examples: string[] = [];

const parses = (code: string): boolean => {
  for (const sourceType of ['script', 'module'] as const) {
    try {
      parse(code, { ecmaVersion: 'latest', sourceType, allowHashBang: true, allowReturnOutsideFunction: true });
      return true;
    } catch {
      /* try next */
    }
  }
  return false;
};

function visit(dir: string): void {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) {
      visit(full);
      continue;
    }
    if (!e.isFile() || !['.js', '.cjs', '.mjs'].includes(extname(e.name))) continue;
    if (lstatSync(full).size > 1024 * 1024) continue;
    stats.files++;
    const src = readFileSync(full, 'utf8');
    if (!HINT.test(src)) continue;
    stats.candidates++;
    const out = transformSource(src);
    if (out.skipped) {
      stats.skipped++;
      continue;
    }
    if (out.code === src) {
      stats.unchanged++;
      continue;
    }
    stats.changed++;
    for (const [r, n] of Object.entries(out.changes)) {
      rules[r] = (rules[r] ?? 0) + n;
      stats.replacements += n;
    }
    if (!parses(out.code)) {
      stats.brokenOutput++;
      broken.push(full);
    }
    if (transformSource(out.code).code !== out.code) stats.notIdempotent++;
    if (examples.length < 3) {
      const a = src.split('\n');
      const b = out.code.split('\n');
      const i = b.findIndex((l, k) => l !== a[k]);
      if (i >= 0) examples.push(`${full.replace(root, '')}:${i + 1}\n  - ${(a[i] ?? '').trim().slice(0, 150)}\n  + ${(b[i] ?? '').trim().slice(0, 150)}`);
    }
  }
}

visit(root);
console.log(JSON.stringify(stats, null, 2));
console.log('replacements by rule:', JSON.stringify(rules));
if (broken.length > 0) console.log('OUTPUT DID NOT PARSE:', broken.slice(0, 5));
for (const e of examples) console.log(e);
