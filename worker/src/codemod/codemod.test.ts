import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { parse } from 'acorn';
import { DockerRunner } from '../sandbox/docker';
import { applyCodemod, summarizeCodemod } from './apply';
import { transformSource } from './transform';

const t = (src: string) => transformSource(src);

describe('transformSource: util.is* helpers', () => {
  it('rewrites the simple type checks', () => {
    const r = t("var util = require('util');\nif (util.isString(x)) a(); if (util.isNumber(y)) b(); var n = util.isNull(z);");
    expect(r.code).toBe("var util = require('util');\nif (typeof x === 'string') a(); if (typeof y === 'number') b(); var n = z === null;");
    expect(r.changes).toEqual({ 'util.isString': 1, 'util.isNumber': 1, 'util.isNull': 1 });
  });

  it('covers every removed helper', () => {
    const names = ['isBoolean', 'isNull', 'isNullOrUndefined', 'isNumber', 'isString', 'isSymbol', 'isUndefined', 'isFunction', 'isObject', 'isPrimitive', 'isRegExp', 'isDate', 'isError', 'isBuffer'];
    for (const name of names) {
      const r = t(`var util = require('util'); var r = util.${name}(v);`);
      expect(r.code, name).not.toContain(`util.${name}`);
      expect(r.changes, name).toEqual({ [`util.${name}`]: 1 });
    }
  });

  it('works through require("sys"), node:util, destructuring and aliases', () => {
    expect(t("var sys = require('sys'); sys.isString(a);").code).toContain("typeof a === 'string'");
    expect(t("const u = require('node:util'); u.isString(a);").code).toContain("typeof a === 'string'");
    expect(t("const { isString } = require('util'); isString(a);").code).toContain("typeof a === 'string'");
    expect(t("const { isString: isStr } = require('util'); isStr(a);").code).toContain("typeof a === 'string'");
    expect(t("var isArr = require('util').isString; isArr(a);").code).toContain("typeof a === 'string'");
    expect(t("require('util').isString(a);").code).toContain("typeof a === 'string'");
  });

  it('keeps operator precedence right', () => {
    expect(t("var util = require('util'); var r = !util.isString(a);").code).toContain("!(typeof a === 'string')");
    expect(t("var util = require('util'); var r = util.isString(a) && b;").code).toContain("typeof a === 'string' && b");
    expect(t("var util = require('util'); var r = x + util.isString(a);").code).toContain("x + (typeof a === 'string')");
    expect(t("var util = require('util'); var r = util.isObject(a) || b;").code).toContain("a !== null && typeof a === 'object' || b");
    expect(t("var util = require('util'); var r = util.isPrimitive(a) && b;").code).toContain('&& b');
    expect(t("var util = require('util'); var r = util.isPrimitive(a) && b;").code).toContain("(a === null ||");
    expect(t("var util = require('util'); var r = util.isString(a + b);").code).toContain("typeof (a + b) === 'string'");
    expect(t("var util = require('util'); var r = util.isString(a)(1);").code).toContain("(typeof a === 'string')(1)");
  });

  it('turns a bare reference into a small function', () => {
    const r = t("var util = require('util'); var strings = list.filter(util.isString);");
    expect(r.code).toContain("list.filter((function (v) { return typeof v === 'string'; }))");
  });

  it('does not repeat an argument that has side effects', () => {
    expect(t("var util = require('util'); util.isObject(next());").code).toContain('util.isObject(next())');
    expect(t("var util = require('util'); util.isObject(a.b);").code).toContain("a.b !== null && typeof a.b === 'object'");
  });

  it('leaves alone anything it cannot be sure about', () => {
    // util is a function parameter here, so it may be anything
    expect(t("function f(util) { return util.isString(a); }").code).toContain('util.isString(a)');
    // the name is reused for something else
    expect(t("var util = require('util'); util = {}; util.isString(a);").code).toContain('util.isString(a)');
    // patched by the code itself
    expect(t("var util = require('util'); util.isString = function () { return true; }; util.isString(a);").code).toContain('util.isString(a)');
    // not the core module
    expect(t("var util = require('./util'); util.isString(a);").code).toContain('util.isString(a)');
    expect(t("var util = require('lodash'); util.isString(a);").code).toContain('util.isString(a)');
    // wrong number of arguments
    expect(t("var util = require('util'); util.isString();").code).toContain('util.isString()');
    expect(t("var util = require('util'); util.isString(...args);").code).toContain('util.isString(...args)');
    // shadowed or redefined globals
    expect(t("var Buffer = require('buffer').Buffer; var util = require('util'); util.isBuffer(a);").code).toContain('util.isBuffer(a)');
  });

  it('does not touch text that only looks like a call', () => {
    const src = "var util = require('util');\n// util.isString(a)\nvar s = 'util.isString(a)';\n/* util.isNumber(b) */\n";
    expect(t(src).code).toBe(src);
  });

  it('handles nested calls and leaves valid code', () => {
    const r = t("var util = require('util'); var r = util.isString(util.isNumber(a) ? b : c);");
    expect(r.code).toBe("var util = require('util'); var r = typeof (typeof a === 'number' ? b : c) === 'string';");
    expect(() => parse(r.code, { ecmaVersion: 'latest' })).not.toThrow();
  });

  it('works in ES modules that use require through createRequire only when require is not redefined', () => {
    const src = "import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);\nconst util = require('util');\nutil.isString(a);";
    expect(t(src).code).toBe(src);
  });

  it('keeps hashbangs and returns files that cannot be parsed unchanged', () => {
    expect(t("#!/usr/bin/env node\nvar util = require('util'); util.isString(a);").code.startsWith('#!/usr/bin/env node\n')).toBe(true);
    const bad = "var util = require('util'); util.isString(a) {{{";
    expect(t(bad)).toMatchObject({ code: bad, skipped: 'could not be parsed' });
  });
});

describe('transformSource: fs constants', () => {
  it('moves F_OK and friends to fs.constants', () => {
    const r = t("var fs = require('fs'); fs.access(p, fs.R_OK | fs.W_OK, cb); var x = fs.F_OK;");
    expect(r.code).toContain('fs.constants.R_OK | fs.constants.W_OK');
    expect(r.code).toContain('var x = fs.constants.F_OK');
    expect(r.changes).toEqual({ 'fs.R_OK': 1, 'fs.W_OK': 1, 'fs.F_OK': 1 });
    expect(t("const fs = require('node:fs'); fs.X_OK;").code).toContain('fs.constants.X_OK');
  });

  it('leaves other objects and assignments alone', () => {
    expect(t("var fs = require('graceful-fs'); fs.F_OK;").code).toContain('fs.F_OK');
    expect(t("var fs = require('fs'); fs.F_OK = 1;").code).toContain('fs.F_OK = 1');
    expect(t("var fs = require('fs'); fs.constants.F_OK;").code).toBe("var fs = require('fs'); fs.constants.F_OK;");
  });
});

describe('transformSource: properties', () => {
  const idents = fc.constantFrom('a', 'b', 'value', 'x1');
  const rules = fc.constantFrom('isString', 'isNumber', 'isFunction', 'isObject', 'isNull', 'isPrimitive', 'isError', 'isRegExp');
  const context = fc.constantFrom(
    (c: string) => `var r = ${c};`,
    (c: string) => `var r = !${c};`,
    (c: string) => `var r = ${c} && ok;`,
    (c: string) => `var r = ok || ${c};`,
    (c: string) => `var r = [${c}];`,
    (c: string) => `if (${c}) { go(); }`,
    (c: string) => `var r = ${c} ? 1 : 2;`,
    (c: string) => `var r = 1 + ${c};`,
    (c: string) => `var r = (${c}) === true;`,
  );

  it('always produces code that parses, and removes every util.is* call', () => {
    fc.assert(
      fc.property(rules, idents, context, (rule, id, ctx) => {
        const src = `var util = require('util');\n${ctx(`util.${rule}(${id})`)}`;
        const out = t(src);
        expect(() => parse(out.code, { ecmaVersion: 'latest', allowReturnOutsideFunction: true })).not.toThrow();
        expect(out.code).not.toContain(`util.${rule}`);
      }),
    );
  });

  it('is idempotent: a second run changes nothing', () => {
    fc.assert(
      fc.property(rules, idents, context, (rule, id, ctx) => {
        const once = t(`var util = require('util');\n${ctx(`util.${rule}(${id})`)}`).code;
        expect(t(once)).toMatchObject({ code: once, changes: {} });
      }),
    );
  });

  it('never throws on arbitrary text', () => {
    fc.assert(fc.property(fc.string(), (s) => { t(s); }));
  });
});

describe('applyCodemod', () => {
  const base = mkdtempSync(join(tmpdir(), 'necro-codemod-'));
  afterAll(() => rmSync(base, { recursive: true, force: true }));
  let n = 0;
  const make = (files: Record<string, string>): string => {
    const dir = join(base, `r${n++}`);
    for (const [p, c] of Object.entries(files)) {
      mkdirSync(join(dir, p, '..'), { recursive: true });
      writeFileSync(join(dir, p), c);
    }
    return dir;
  };
  const U = "var util = require('util');\n";

  it('rewrites source files and reports a summary', () => {
    const dir = make({ 'index.js': `${U}exports.a = function (x) { return util.isString(x); };`, 'lib/b.cjs': `${U}util.isNumber(1);` });
    const r = applyCodemod(dir);
    expect(r.files.map((f) => f.path).sort()).toEqual(['index.js', 'lib/b.cjs']);
    expect(readFileSync(join(dir, 'index.js'), 'utf8')).toContain("typeof x === 'string'");
    expect(summarizeCodemod(r)).toBe('util.isNumber x1, util.isString x1 in 2 files');
  });

  it('leaves tests, node_modules, .git, non-source files and symlinks alone', () => {
    const dir = make({
      'src/a.js': `${U}util.isString(x);`,
      'test/a.js': `${U}util.isString(x);`,
      'src/a.test.js': `${U}util.isString(x);`,
      'node_modules/dep/i.js': `${U}util.isString(x);`,
      '.git/hook.js': `${U}util.isString(x);`,
      'README.md': 'util.isString(x)',
    });
    const outside = join(base, `outside${n++}.js`);
    writeFileSync(outside, `${U}util.isString(x);`);
    symlinkSync(outside, join(dir, 'link.js'));
    const r = applyCodemod(dir);
    expect(r.files.map((f) => f.path)).toEqual(['src/a.js']);
    for (const p of ['test/a.js', 'src/a.test.js', 'node_modules/dep/i.js', '.git/hook.js']) {
      expect(readFileSync(join(dir, p), 'utf8'), p).toContain('util.isString(x)');
    }
    expect(readFileSync(outside, 'utf8')).toContain('util.isString(x)');
  });

  it('reports files it could not handle and does not change them', () => {
    const bad = `${U}util.isString(x) {{{`;
    const dir = make({ 'bad.js': bad });
    const r = applyCodemod(dir);
    expect(r.files).toEqual([]);
    expect(r.skipped).toEqual([{ path: 'bad.js', reason: 'could not be parsed' }]);
    expect(readFileSync(join(dir, 'bad.js'), 'utf8')).toBe(bad);
    expect(summarizeCodemod(r)).toBe('no removed Node APIs found');
  });
});

// ---------- the real check: same answers as Node's own helpers ----------
// Run with: RUN_DOCKER_TESTS=1 npm test   (needs `npm run docker:build` once, for Node 22 and Node 24)

describe.runIf(process.env.RUN_DOCKER_TESTS === '1')('codemod output matches Node itself (integration)', () => {
  const runner = new DockerRunner();
  const dir = mkdtempSync(join(tmpdir(), 'necro-diff-'));
  chmodSync(dir, 0o777);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const NAMES = ['isBoolean', 'isNull', 'isNullOrUndefined', 'isNumber', 'isString', 'isSymbol', 'isUndefined', 'isFunction', 'isObject', 'isPrimitive', 'isRegExp', 'isDate', 'isError', 'isBuffer'];
  const VALUES = `[
    undefined, null, true, false, 0, -0, 1, NaN, Infinity, 10n, '', 'a', '0', Symbol('s'),
    [], [1], {}, { a: 1 }, Object.create(null), function () {}, () => {}, class A {}, async function () {},
    new Date(), new Date(NaN), /x/g, new RegExp('y'), new Error('e'), new TypeError('t'), Object.create(Error.prototype),
    { name: 'Error', message: 'fake' }, Buffer.from('x'), new Uint8Array(2), new Map(), new Set(), new Number(1), new String('s'), new Boolean(false),
    Promise.resolve(), Math, JSON, globalThis, new Proxy({}, {}), Object.assign(() => {}, { x: 1 }),
    { [Symbol.toStringTag]: 'Error' }, { [Symbol.toStringTag]: 'RegExp' }
  ]`;

  it('gives the same answer as util.is* on Node 22 for every helper and many values', async () => {
    const original = NAMES.map((n) => `exports.${n} = function (v) { return util.${n}(v); };`).join('\n');
    writeFileSync(join(dir, 'original.js'), `var util = require('util');\n${original}\n`);
    const out = transformSource(`var util = require('util');\n${original}\n`);
    expect(out.skipped).toBeUndefined();
    expect(out.code).not.toMatch(/util\.is[A-Z]/);
    writeFileSync(join(dir, 'revived.js'), out.code);
    writeFileSync(
      join(dir, 'compare.js'),
      `var a = require('./original'); var b = require('./revived');
var values = ${VALUES}; var bad = [];
Object.keys(a).forEach(function (name) {
  values.forEach(function (v, i) {
    var x = a[name](v), y = b[name](v);
    if (x !== y) bad.push(name + '#' + i + ': ' + x + ' vs ' + y);
  });
});
console.log(JSON.stringify({ checked: Object.keys(a).length * values.length, bad: bad }));
`,
    );
    const r = await runner.run({ image: 'necromancer-node:22', cmd: ['node', 'compare.js'], workdir: dir, network: 'none', timeoutMs: 60_000 });
    expect(r.exitCode, r.stderr).toBe(0);
    const result = JSON.parse(r.stdout.trim().split('\n').at(-1) as string) as { checked: number; bad: string[] };
    expect(result.bad).toEqual([]);
    expect(result.checked).toBeGreaterThan(600);
  }, 120_000);

  it('runs the revived code on Node 24 and fs constants are the same numbers as before', async () => {
    writeFileSync(
      join(dir, 'revived24.js'),
      `var fs = require('fs');\nexports.codes = [fs.F_OK, fs.R_OK, fs.W_OK, fs.X_OK];\n`,
    );
    const out = transformSource(readFileSync(join(dir, 'revived24.js'), 'utf8'));
    writeFileSync(join(dir, 'revived24.js'), out.code);
    const r = await runner.run({
      image: 'necromancer-node:latest', cmd: ['node', '-e', "console.log(JSON.stringify(require('./revived24').codes))"],
      workdir: dir, network: 'none', timeoutMs: 60_000,
    });
    expect(r.exitCode, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout.trim())).toEqual([0, 4, 2, 1]);
  }, 120_000);
});

// ---------- the skill that wraps the codemod ----------

describe('modernize-node-apis skill', () => {
  const skillDir = join(dirname(fileURLToPath(import.meta.url)), '../../../.kiro/skills/modernize-node-apis');
  const script = join(skillDir, 'scripts/modernize.mjs');
  const base = mkdtempSync(join(tmpdir(), 'necro-skill-'));
  afterAll(() => rmSync(base, { recursive: true, force: true }));

  it('has valid frontmatter that follows the Agent Skills format', () => {
    const md = readFileSync(join(skillDir, 'SKILL.md'), 'utf8');
    const fm = /^---\n([\s\S]*?)\n---\n/.exec(md)?.[1] ?? '';
    const name = /^name: (.+)$/m.exec(fm)?.[1];
    const description = /^description: (.+)$/m.exec(fm)?.[1] ?? '';
    expect(name).toBe('modernize-node-apis'); // must equal the folder name
    expect(name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect((name ?? '').length).toBeLessThanOrEqual(64);
    expect(description.length).toBeGreaterThan(50);
    expect(description.length).toBeLessThanOrEqual(1024);
    expect(md).toContain('scripts/modernize.mjs');
  });

  it('lists in its table every rule the codemod really has', () => {
    const md = readFileSync(join(skillDir, 'SKILL.md'), 'utf8');
    for (const n of ['isString', 'isNumber', 'isBoolean', 'isSymbol', 'isFunction', 'isUndefined', 'isNull', 'isNullOrUndefined', 'isObject', 'isPrimitive', 'isError', 'isRegExp', 'isDate', 'isBuffer']) {
      expect(md, n).toContain(`util.${n}(x)`);
    }
    expect(md).toContain('fs.F_OK');
  });

  it('ships a bundled script that gives the same output as the library code', () => {
    expect(existsSync(script), 'run `npm run skill:build` from the repository root').toBe(true);
    const sample = [
      "var util = require('util'); var fs = require('fs');",
      ...['isBoolean', 'isNull', 'isNullOrUndefined', 'isNumber', 'isString', 'isSymbol', 'isUndefined', 'isFunction', 'isObject', 'isPrimitive', 'isRegExp', 'isDate', 'isError', 'isBuffer'].map((n) => `exports.${n} = function (v) { return util.${n}(v); };`),
      'fs.access(p, fs.F_OK | fs.R_OK | fs.W_OK | fs.X_OK, cb);',
    ].join('\n');
    const dir = join(base, 'repo');
    mkdirSync(join(dir, 'test'), { recursive: true });
    writeFileSync(join(dir, 'index.js'), sample);
    writeFileSync(join(dir, 'test', 'x.js'), sample);

    const dry = execFileSync('node', [script, dir, '--dry-run', '--json'], { encoding: 'utf8' });
    expect(JSON.parse(dry)).toMatchObject({ dryRun: true, scanned: 1 });
    expect(readFileSync(join(dir, 'index.js'), 'utf8')).toBe(sample); // a dry run writes nothing

    const out = JSON.parse(execFileSync('node', [script, dir, '--json'], { encoding: 'utf8' })) as { files: { path: string }[]; totals: Record<string, number> };
    expect(out.files.map((f) => f.path)).toEqual(['index.js']);
    expect(Object.keys(out.totals)).toHaveLength(18);
    expect(readFileSync(join(dir, 'index.js'), 'utf8')).toBe(transformSource(sample).code); // bundle is not stale
    expect(readFileSync(join(dir, 'test', 'x.js'), 'utf8')).toBe(sample); // tests are never touched
  });

  it('fails with a usage message on bad arguments and for a path that is not a directory', () => {
    for (const args of [[], ['--nope', base], [join(base, 'missing')]]) {
      let code = 0;
      try {
        execFileSync('node', [script, ...args], { encoding: 'utf8', stdio: 'pipe' });
      } catch (e) {
        code = (e as { status: number }).status;
      }
      expect(code, JSON.stringify(args)).toBe(2);
    }
  });
});
