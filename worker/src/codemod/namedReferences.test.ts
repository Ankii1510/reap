import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ts from 'typescript';
import { afterAll, describe, expect, it } from 'vitest';
import { transformSource } from './transform';

const scratch = mkdtempSync(join(tmpdir(), 'reap-named-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const run = (src: string, path = 'a.js') => transformSource(src, { path });

describe('bare names that were imported from util', () => {
  it('rewrites a bare reference to a named import and removes the import that is now unused', () => {
    const r = run("import { isString } from 'util';\nconst xs = [1, 'a'].filter(isString);\n");
    expect(r.changes).toEqual({ 'util.isString': 1 });
    expect(r.code).not.toMatch(/import/);
    expect(r.code).toContain("typeof v === 'string'");
  });
  it('does the same for a name taken out of require', () => {
    const r = run("const { isNumber } = require('util');\nconst xs = list.filter(isNumber);\n");
    expect(r.changes).toEqual({ 'util.isNumber': 1 });
    expect(r.code).toContain("typeof v === 'number'");
  });
  it('keeps the type predicate in TypeScript', () => {
    const r = run("import { isString } from 'util';\nconst xs: unknown[] = [];\nconst ys: string[] = xs.filter(isString);\n", 'a.ts');
    expect(r.code).toContain('v is string');
    const file = join(scratch, 'pred.ts');
    writeFileSync(file, r.code);
    const program = ts.createProgram([file], { strict: true, noEmit: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, types: [] });
    expect(ts.getPreEmitDiagnostics(program).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))).toEqual([]);
  });
  it('removes only the unused name from a line that imports other names too', () => {
    const r = run("import { isString, inspect } from 'util';\nconsole.log(isString('a'), inspect({}));\n");
    expect(r.code.split('\n')[0]).toBe("import { inspect } from 'util';");
  });
  it('removes only the unused name from a multi-line import, and keeps a default import', () => {
    expect(run("import {\n  isString,\n  inspect,\n  isNumber\n} from 'util';\nlog(isString(1), inspect(1), isNumber(2));\n").code).toMatch(/^import \{\n {2}inspect\n\} from 'util';/);
    expect(run("import util, { isString } from 'util';\nutil.inspect(1);\nisString('a');\n").code.split('\n')[0]).toBe("import util from 'util';");
  });
  it('leaves the import alone when the name is still used another way', () => {
    const r = run("import { isString } from 'util';\nconst o = { isString };\nconst xs = a.filter(isString);\n");
    expect(r.code.split('\n')[0]).toBe("import { isString } from 'util';");
  });
  it('uses util.types for a bare isDate, through a new import', () => {
    const r = run("import { isDate } from 'util';\nconst xs = a.filter(isDate);\n");
    expect(r.code).toContain("import { types as utilTypes } from 'util';");
    expect(r.code).toContain('utilTypes.isDate(v)');
  });
  it('does not turn a renamed destructuring target into a function', () => {
    const r = run("const { isString: isStr } = require('util');\nconst ok = isStr('a');\nconst xs = list.filter(isStr);\n");
    expect(r.code).toContain('const { isString: isStr } = require');
    expect(r.code).toContain("filter((function (v) { return typeof v === 'string'; }))");
  });
  it('leaves a shadowed name alone', () => {
    const src = "import { isString } from 'util';\nfunction f(isString) { return [1].filter(isString); }\n";
    expect(run(src).changes).toEqual({});
  });
});

describe('fs constants that were imported by name', () => {
  it('rewrites `import { F_OK } from "fs"` to fs.constants through a new import and drops the old one', () => {
    const r = run("import { F_OK, access } from 'fs';\naccess('x', F_OK, () => {});\n");
    expect(r.changes).toEqual({ 'fs.F_OK': 1 });
    expect(r.code).toContain("import { constants as fsConstants } from 'fs';");
    expect(r.code).toContain('fsConstants.F_OK');
    expect(r.code).toContain("import { access } from 'fs';");
    expect(r.code).not.toMatch(/import \{[^}]*\bF_OK\b/);
  });
  it('rewrites a destructured require', () => {
    const r = run("const { F_OK, access } = require('node:fs');\naccess('x', F_OK, cb);\n");
    expect(r.code).toContain("require('node:fs').constants.F_OK");
  });
  it('does not touch names that are not the fs constants', () => {
    expect(run("import { F_OK } from './mine.js';\nuse(F_OK);\n").changes).toEqual({});
    expect(run("import { F_OK } from 'fs';\nfunction g(F_OK) { return use(F_OK); }\n").changes).toEqual({});
  });
});

describe('the rewritten code runs on this Node.js', () => {
  it('works where util.is* and fs.F_OK are gone or deprecated, for ES modules', () => {
    const src = [
      "import { isString, isNumber, isDate } from 'util';",
      "import { F_OK, accessSync } from 'node:fs';",
      "const out = [[1, 'a', 2].filter(isString), [1, 'a', 2].filter(isNumber), [new Date(), 1].filter(isDate).length];",
      "accessSync(import.meta.filename, F_OK);",
      "console.log(JSON.stringify(out));",
    ].join('\n');
    const r = run(src, 'x.mjs');
    expect(r.changes).toMatchObject({ 'util.isString': 1, 'util.isNumber': 1, 'util.isDate': 1, 'fs.F_OK': 1 });
    const file = join(scratch, 'x.mjs');
    writeFileSync(file, r.code);
    expect(execFileSync(process.execPath, ['--no-warnings', file], { encoding: 'utf8' }).trim()).toBe('[["a"],[1,2],1]');
  });
  it('works for CommonJS', () => {
    const src = "const { isString } = require('util');\nconst { F_OK, accessSync } = require('fs');\naccessSync(__filename, F_OK);\nconsole.log(JSON.stringify(['a', 1].filter(isString)));\n";
    const r = run(src, 'x.cjs');
    const file = join(scratch, 'x.cjs');
    writeFileSync(file, r.code);
    expect(execFileSync(process.execPath, ['--no-warnings', file], { encoding: 'utf8' }).trim()).toBe('["a"]');
  });
});
