import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import ts from 'typescript';
import { afterAll, describe, expect, it } from 'vitest';
import { DockerRunner } from '../sandbox/docker';
import { transformSource } from './transform';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), 'reap-ts-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const ts_ = (src: string, path = 'a.ts') => transformSource(src, { path });

/** Type errors that the real TypeScript compiler reports, with the Node.js 20 types (which still declare util.isString and friends). */
function typeErrors(code: string, name = 'file.ts', module: ts.ModuleKind = ts.ModuleKind.ESNext): string[] {
  const file = join(scratch, `${Math.random().toString(36).slice(2)}-${name}`);
  writeFileSync(file, code);
  const program = ts.createProgram([file], {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    module,
    moduleResolution: module === ts.ModuleKind.CommonJS ? ts.ModuleResolutionKind.Node10 : ts.ModuleResolutionKind.Bundler,
    skipLibCheck: true,
    types: ['node'],
    typeRoots: [join(ROOT, 'node_modules/@types')],
  });
  return ts.getPreEmitDiagnostics(program).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
}

/** Syntax errors only, which also works for JSX. */
function syntaxErrors(code: string, name: string): string[] {
  const out = ts.transpileModule(code, { fileName: name, reportDiagnostics: true, compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ES2022 } });
  return (out.diagnostics ?? []).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
}

describe('TypeScript: imports', () => {
  it('rewrites calls through a default import, a namespace import and import-equals', () => {
    expect(ts_("import util from 'node:util';\nexport const a = (x: unknown) => util.isString(x);\nexport const keep = util.inspect;\n").code).toContain("(x: unknown) => typeof x === 'string'");
    expect(ts_("import * as util from 'util';\nexport const a = (x: unknown) => util.isNumber(x);\nexport const keep = util.inspect;\n").code).toContain("typeof x === 'number'");
    expect(ts_("import util = require('util');\nexport const a = (x: unknown) => util.isBoolean(x);\nexport const keep = util.inspect;\n").code).toContain("typeof x === 'boolean'");
    expect(ts_("import sys from 'sys';\nexport const a = (x: unknown) => sys.isNull(x);\nexport const keep = sys.inspect;\n").code).toContain('x === null');
  });

  it('rewrites named imports, with an alias, and drops the removed names and keeps the others', () => {
    const r = ts_("import { isString, isNumber as isNum, promisify } from 'util';\nexport const a = (x: unknown) => isString(x) || isNum(x);\nexport const p = promisify;\n");
    expect(r.code).toContain("typeof x === 'string' || typeof x === 'number'");
    expect(r.changes).toEqual({ 'util.isString': 1, 'util.isNumber': 1 });
    // The names that util no longer exports must leave the line, or the import fails in Node 23 and newer.
    expect(r.code).toContain("import { promisify } from 'util';");
  });

  it('removes an import whose every name is no longer used, and only then', () => {
    const only = ts_("import util from 'util';\nexport const a = (x: unknown) => util.isString(x);\n");
    expect(only.code).toBe("export const a = (x: unknown) => typeof x === 'string';\n");
    const still = ts_("import util from 'util';\nexport const a = (x: unknown) => util.isString(x);\nexport const b = util.inspect;\n");
    expect(still.code).toContain("import util from 'util';");
    const typeUse = ts_("import util from 'util';\nexport const a = (x: unknown) => util.isString(x);\nexport type T = typeof util;\n");
    expect(typeUse.code).toContain("import util from 'util';");
  });

  it('takes fs.F_OK from a default or namespace import of fs', () => {
    expect(ts_("import fs from 'node:fs';\nfs.accessSync('.', fs.F_OK);\nfs.readFileSync('x');\n").code).toContain('fs.constants.F_OK');
    expect(ts_("import * as fs from 'fs';\nfs.accessSync('.', fs.R_OK | fs.W_OK);\nfs.readFileSync('x');\n").code).toContain('fs.constants.R_OK | fs.constants.W_OK');
  });

  it('reaches util.types without require in a module: through the namespace, or through a new import', () => {
    expect(ts_("import util from 'util';\nexport const a = (x: unknown) => util.isRegExp(x) && util.isDate(x);\nexport const b = util.inspect;\n").code).toContain('util.types.isRegExp(x) && util.types.isDate(x)');
    const named = ts_("import { isDate } from 'util';\nexport const a = (x: unknown) => isDate(x);\n");
    expect(named.code).toContain('utilTypes.isDate(x)');
    expect(named.code).toContain("import { types as utilTypes } from 'util';");
    expect(named.code).not.toContain('require(');
    expect(named.changes).toEqual({ 'util.isDate': 1 });
  });

  it('leaves a type-only import and a local name that hides the module alone', () => {
    const typeOnly = "import type { isString } from 'util';\nexport const a = (x: unknown) => isString(x);\n";
    expect(ts_(typeOnly).code).toBe(typeOnly);
    const shadow = "import util from 'util';\nexport function f(util: { isString(x: unknown): boolean }, x: unknown) { return util.isString(x); }\nexport const k = util.inspect;\n";
    expect(ts_(shadow).code).toBe(shadow);
    const param = "import util from 'util';\nexport class C { constructor(private util: { isString(x: unknown): boolean }) {} f(x: unknown) { return this.util.isString(x); } }\nexport const k = util.inspect;\n";
    expect(ts_(param).code).toBe(param);
  });

  it('leaves alone a file that redefines require, and a utilTypes name that is already taken', () => {
    const own = "import util from 'util';\nconst require = (n: string) => n;\nexport const a = (x: unknown) => util.isString(x);\n";
    expect(ts_(own).code).toBe(own);
    const taken = "import { isDate } from 'util';\nconst utilTypes = 1;\nexport const a = (x: unknown) => isDate(x) && utilTypes;\n";
    expect(ts_(taken).code).toBe(taken);
  });
});

describe('TypeScript: type guards keep narrowing', () => {
  it('isError becomes a call with a type predicate, and the result compiles where the original did', () => {
    const src = "import util from 'util';\nexport const m = (e: unknown): string => (util.isError(e) ? e.message : 'no');\nexport const keep = util.inspect;\n";
    expect(typeErrors(src)).toEqual([]);
    const r = ts_(src);
    expect(r.code).toContain('(v: unknown): v is Error');
    expect(r.code).toContain('(e) ? e.message');
    expect(typeErrors(r.code)).toEqual([]);
    expect(Object.keys(r.changes)).toEqual(['util.isError']);
  });

  it('isError with an argument that has side effects is also rewritten in TypeScript, because the argument appears once', () => {
    const r = ts_("import util from 'util';\nexport const a = () => util.isError(next());\ndeclare function next(): unknown;\nexport const keep = util.inspect;\n");
    expect(r.code).toContain('(next())');
    expect(r.code).not.toContain('util.isError');
  });

  it('a bare reference keeps its predicate, so filter gives the same array type', () => {
    const src = "import util from 'util';\nexport const strings: string[] = ['a', 1, null].filter(util.isString);\nexport const dates: Date[] = [new Date(), 1].filter(util.isDate);\nexport const keep = util.inspect;\n";
    expect(typeErrors(src)).toEqual([]);
    const r = ts_(src);
    expect(r.code).toContain('(v: unknown): v is string =>');
    expect(r.code).toContain('(v: unknown): v is Date =>');
    expect(typeErrors(r.code)).toEqual([]);
  });

  it('in plain JavaScript isError stays the short expression', () => {
    expect(transformSource("var util = require('util'); var r = util.isError(e);").code).toContain("Object.prototype.toString.call(e) === '[object Error]' || e instanceof Error");
  });
});

describe('TypeScript: syntax that must still parse', () => {
  const rich = `
import util from 'node:util';
import type { Foo } from './foo';
enum Color { Red = 1, Green }
abstract class Base<T extends object = {}> implements Foo {
  protected abstract name: string;
  constructor(public readonly id: number, private tag?: string) {}
  static create<U>(this: new () => U): U { return new this(); }
  get label(): string { return this.tag ?? 'none'; }
  check(x: unknown): x is string { return util.isString(x); }
}
function overload(a: string): string;
function overload(a: number): number;
function overload(a: any): any { return a; }
const v = { a: 1 } satisfies Record<string, number>;
const w = (v as unknown as { a: number })!.a;
const maybe = (globalThis as any)?.x?.y ?? 0;
declare module 'foo' { export const z: number; }
namespace NS { export const k = Color.Red; }
export type Mapped<T> = { readonly [K in keyof T]?: T[K] extends string ? K : never };
export const t = <T,>(x: T): T => x;
export default Base;
`;
  it('reads decorators, generics, enums, overloads, satisfies, namespaces and declare blocks', () => {
    const r = ts_(rich);
    expect(r.skipped).toBeUndefined();
    expect(r.code).toContain("return typeof x === 'string';");
    expect(syntaxErrors(r.code, 'a.ts')).toEqual([]);
  });

  it('reads decorators from Angular and Nest', () => {
    const src = "import util from 'util';\n@Component({ selector: 'x' })\nexport class A { @Input() v!: string; @HostListener('click') on(e: unknown) { return util.isFunction(e); } }\ndeclare function Component(o: object): ClassDecorator;\ndeclare function Input(): PropertyDecorator;\ndeclare function HostListener(n: string): MethodDecorator;\nexport const k = util.inspect;\n";
    const r = ts_(src);
    expect(r.skipped).toBeUndefined();
    expect(r.code).toContain("typeof e === 'function'");
  });

  it('reads TSX and JSX, and React code in a plain .js file', () => {
    const tsx = "import util from 'util';\nexport const B = ({ onClick }: { onClick?: unknown }) => <button disabled={!util.isFunction(onClick)}>{util.isString(onClick) ? 'a' : <b>b</b>}</button>;\nexport const k = util.inspect;\n";
    const r = ts_(tsx, 'b.tsx');
    expect(r.skipped).toBeUndefined();
    expect(r.code).toContain("disabled={!(typeof onClick === 'function')}");
    expect(r.code).toContain("{typeof onClick === 'string' ? 'a'");
    expect(syntaxErrors(r.code, 'b.tsx')).toEqual([]);
    const jsx = "const util = require('util');\nmodule.exports = (p) => <i>{util.isString(p) ? p : 'x'}</i>;\n";
    expect(ts_(jsx, 'c.jsx').code).toContain("typeof p === 'string'");
    expect(ts_(jsx, 'c.js').code).toContain("typeof p === 'string'"); // acorn cannot read JSX, so Babel does
  });

  it('keeps a hashbang, and reports a file that is not valid TypeScript without changing it', () => {
    expect(ts_("#!/usr/bin/env node\nimport util from 'util';\nexport const a = (x: unknown) => util.isString(x);\nexport const k = util.inspect;\n").code.startsWith('#!/usr/bin/env node\n')).toBe(true);
    const broken = "import util from 'util'; export const a = (x: ) => util.isString(;";
    const r = ts_(broken);
    expect(r.skipped).toBe('could not be parsed');
    expect(r.code).toBe(broken);
  });

  it('does not throw on arbitrary text, in any dialect', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), fc.constantFrom('a.ts', 'a.tsx', 'a.jsx', 'a.mts', 'a.js'), (s, path) => {
        const r = transformSource(s, { path });
        return typeof r.code === 'string';
      }),
      { numRuns: 200 },
    );
  });
});

describe('TypeScript: the result compiles', () => {
  interface Sample {
    src: string;
    /** False when the original cannot compile with the Node.js 20 types (for example it uses fs.F_OK), so only the result is checked. */
    originalCompiles: boolean;
    module?: ts.ModuleKind;
  }
  const samples: Record<string, Sample> = {
    'type guards narrow the same way': {
      originalCompiles: true,
      src: `import util from 'node:util';
export function f(x: unknown, y: string | number | null): string {
  if (util.isString(x)) return x.toUpperCase();
  if (util.isNumber(y)) return (y + 1).toFixed(0);
  if (util.isNull(y)) return 'null';
  return typeof y === 'string' ? y : String(x);
}
export const keep = util.inspect;
`,
    },
    'named imports and a callback': {
      originalCompiles: true,
      src: `import { isString, isFunction, isError, inspect } from 'util';
export const names = ['a', 1, null].filter((v): v is string => isString(v));
export function run(cb: unknown, e: unknown): string {
  if (isFunction(cb)) (cb as () => void)();
  return isError(e) ? e.message : inspect(e);
}
`,
    },
    'import-equals with CommonJS output': {
      originalCompiles: true,
      module: ts.ModuleKind.CommonJS,
      src: `import util = require('util');
import fs = require('fs');
export const ok = (p: string) => { try { fs.accessSync(p); return util.isString(p); } catch { return false; } };
export const s = (v: unknown) => util.isString(v) && util.isObject(v) === false;
export const keep = util.inspect;
`,
    },
    'fs constants, through a namespace import': {
      originalCompiles: false,
      src: `import * as fs from 'fs';
export const ok = (p: string) => { try { fs.accessSync(p, fs.F_OK | fs.R_OK); return true; } catch { return false; } };
`,
    },
    'isRegExp and isDate without require': {
      originalCompiles: true,
      src: `import { isRegExp, isDate, format } from 'util';
export const kind = (v: unknown) => (isRegExp(v) ? 'regexp' : isDate(v) ? 'date' : format('%s', v));
`,
    },
    'isObject, isPrimitive, nullish checks and optional chaining': {
      originalCompiles: true,
      src: `import util from 'util';
interface Box { value?: { n: number } | null }
export function g(b: Box | undefined): number {
  if (util.isNullOrUndefined(b)) return -1;
  if (util.isUndefined(b!.value)) return -2;
  if (util.isObject(b!.value)) return (b!.value as { n: number }).n;
  return util.isPrimitive(b!.value) ? 0 : 1;
}
export const keep = util.inspect;
`,
    },
  };
  for (const [name, sample] of Object.entries(samples)) {
    it(`${name}: the revived code has no type errors`, () => {
      if (sample.originalCompiles) expect(typeErrors(sample.src, 'file.ts', sample.module), 'the original must compile, or this test proves nothing').toEqual([]);
      const r = ts_(sample.src);
      expect(r.skipped).toBeUndefined();
      expect(Object.keys(r.changes).length).toBeGreaterThan(0);
      expect(r.code).not.toMatch(/\butil\.is[A-Z]\w*\(/);
      expect(r.code).not.toMatch(/\bfs\.[FRWX]_OK\b/);
      expect(typeErrors(r.code, 'file.ts', sample.module)).toEqual([]);
    });
  }

  it('the revived code also compiles with unused-name checks turned on', () => {
    const src = "import util from 'util';\nexport const a = (x: unknown) => util.isString(x);\n";
    const r = ts_(src);
    const file = join(scratch, 'unused.ts');
    writeFileSync(file, r.code);
    const program = ts.createProgram([file], { strict: true, noUnusedLocals: true, noEmit: true, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, types: ['node'], typeRoots: [join(ROOT, 'node_modules/@types')], skipLibCheck: true });
    expect(ts.getPreEmitDiagnostics(program).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'))).toEqual([]);
  });
});

describe('TypeScript: properties', () => {
  const ARGS = ['x', 'a.b', 'a[0]', 'x!', 'next()', '(a + b)', 'x as any', '<any>x', 'a?.b', 'await y', '`t${a}`', "'s'", '1', 'null', 'void 0', '[]'];
  const RULES = ['isBoolean', 'isNull', 'isNullOrUndefined', 'isNumber', 'isString', 'isSymbol', 'isUndefined', 'isFunction', 'isObject', 'isPrimitive', 'isError', 'isBuffer'];
  const WRAPS: ((c: string) => string)[] = [
    (c) => `const r = ${c};`,
    (c) => `const r = !${c};`,
    (c) => `const r = ${c} && y;`,
    (c) => `const r = y || ${c};`,
    (c) => `const r = y + ${c};`,
    (c) => `const r = ${c} ? 1 : 2;`,
    (c) => `if (${c}) { y; }`,
    (c) => `const r = [${c}, ${c}];`,
    (c) => `const r = { k: ${c} };`,
    (c) => `const r = \`\${${c}}\`;`,
    (c) => `const r = (${c}).toString();`,
    (c) => `const f = async () => ${c};`,
    (c) => `export default ${c};`,
  ];
  const stmt = fc.tuple(fc.constantFrom(...RULES), fc.constantFrom(...ARGS), fc.constantFrom(...WRAPS)).map(([rule, arg, wrap]) => wrap(`util.${rule}(${arg})`));
  const wrapInAsync = (body: string[]) => `import util from 'util';\nexport async function f(x: any, a: any, b: any, y: any, next: () => any) {\n${body.map((b) => `{ ${b} }`).join('\n')}\n}\nexport const keep = util.inspect;\n`;

  it('always produces code that parses, and removes every util.is* call it can', () => {
    fc.assert(
      fc.property(fc.array(stmt, { minLength: 1, maxLength: 6 }), (stmts) => {
        const src = wrapInAsync(stmts.filter((s) => !s.startsWith('export default')));
        const r = ts_(src);
        if (r.skipped) return false;
        if (syntaxErrors(r.code, 'a.ts').length > 0) return false;
        // isObject and isPrimitive repeat their argument, so they stay when it has side effects.
        const left = [...r.code.matchAll(/util\.(is[A-Z]\w*)\(/g)].map((m) => m[1]);
        return left.every((n) => n === 'isObject' || n === 'isPrimitive');
      }),
      { numRuns: 150 },
    );
  });

  it('gives the same output for .ts and .js when the text is valid in both', () => {
    const jsArgs = ['x', 'a.b', 'a[0]', 'next()', '(a + b)', 'a?.b', '`t${a}`', "'s'", '1', 'null', 'void 0', '[]'];
    // isError differs on purpose: TypeScript gets a type predicate, JavaScript the short expression.
    const jsStmt = fc.tuple(fc.constantFrom(...RULES.filter((r) => r !== 'isError')), fc.constantFrom(...jsArgs), fc.constantFrom(...WRAPS.filter((_, i) => i !== 12))).map(([rule, arg, wrap]) => wrap(`util.${rule}(${arg})`));
    fc.assert(
      fc.property(fc.array(jsStmt, { minLength: 1, maxLength: 5 }), (stmts) => {
        const src = `var util = require('util');\nfunction f(x, a, b, y, next) {\n${stmts.map((b) => `{ ${b} }`).join('\n')}\n}\nexports.keep = util.inspect;\n`;
        const asJs = transformSource(src, { path: 'a.js' });
        const asTs = transformSource(src, { path: 'a.ts' });
        return asJs.code === asTs.code && JSON.stringify(asJs.changes) === JSON.stringify(asTs.changes);
      }),
      { numRuns: 150 },
    );
  });

  it('is idempotent: a second run changes nothing', () => {
    fc.assert(
      fc.property(fc.array(stmt, { minLength: 1, maxLength: 5 }), (stmts) => {
        const once = ts_(wrapInAsync(stmts.filter((s) => !s.startsWith('export default')))).code;
        const twice = ts_(once);
        return twice.code === once && Object.keys(twice.changes).length === 0;
      }),
      { numRuns: 100 },
    );
  });
});

// ---------- the real check: same answers as Node's own helpers, for TypeScript and ES modules ----------
// Run with: RUN_DOCKER_TESTS=1 npm test   (needs `npm run docker:build` once). Node 22 strips the types and still has util.isString.
describe.runIf(process.env.RUN_DOCKER_TESTS === '1')('TypeScript output matches Node itself (integration)', () => {
  const runner = new DockerRunner();
  const dir = mkdtempSync(join(tmpdir(), 'reap-ts-diff-'));
  chmodSync(dir, 0o777);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const NAMES = ['isBoolean', 'isNull', 'isNullOrUndefined', 'isNumber', 'isString', 'isSymbol', 'isUndefined', 'isFunction', 'isObject', 'isPrimitive', 'isRegExp', 'isDate', 'isError', 'isBuffer'];
  const VALUES = `[
    undefined, null, true, false, 0, -0, 1, NaN, Infinity, 10n, '', 'a', '0', Symbol('s'),
    [], [1], {}, { a: 1 }, Object.create(null), function () {}, () => {}, class A {}, async function () {},
    new Date(), new Date(NaN), /x/g, new RegExp('y'), new Error('e'), new TypeError('t'), Object.create(Error.prototype),
    { name: 'Error', message: 'fake' }, Buffer.from('x'), new Uint8Array(2), new Map(), new Set(), new Number(1), new String('s'), new Boolean(false),
    Promise.resolve(), Math, JSON, globalThis, new Proxy({}, {}), Object.assign(() => {}, { x: 1 }),
    { [Symbol.toStringTag]: 'Error' }, { [Symbol.toStringTag]: 'RegExp' }, { [Symbol.toStringTag]: 'Date' }
  ]`;

  const compare = (a: string, b: string) => `import * as a from './${a}'; import * as b from './${b}';
const values: unknown[] = ${VALUES}; const bad: string[] = [];
for (const group of Object.keys(a)) {
  const fa = (a as any)[group], fb = (b as any)[group];
  for (const name of Object.keys(fa)) values.forEach((v, i) => {
    const x = fa[name](v), y = fb[name](v);
    if (x !== y) bad.push(group + '.' + name + '#' + i + ': ' + x + ' vs ' + y);
  });
}
console.log(JSON.stringify({ checked: Object.keys(a).reduce((n, g) => n + Object.keys((a as any)[g]).length, 0) * values.length, bad }));
`;

  async function differential(label: string, original: string, file: string): Promise<void> {
    const out = transformSource(original, { path: file });
    expect(out.skipped, label).toBeUndefined();
    expect(out.code, label).not.toMatch(/(?<!Buffer\.|types\.|utilTypes\.)\bis(Boolean|Null|NullOrUndefined|Number|String|Symbol|Undefined|Function|Object|Primitive|RegExp|Date|Error|Buffer)\(\w+\)/);
    writeFileSync(join(dir, `original-${label}.mts`), original);
    writeFileSync(join(dir, `revived-${label}.mts`), out.code);
    writeFileSync(join(dir, `compare-${label}.mts`), compare(`original-${label}.mts`, `revived-${label}.mts`));
    const r = await runner.run({ image: 'necromancer-node:22', cmd: ['node', '--experimental-strip-types', '--no-warnings', `compare-${label}.mts`], workdir: dir, network: 'none', timeoutMs: 90_000 });
    expect(r.exitCode, r.stderr).toBe(0);
    const result = JSON.parse(r.stdout.trim().split('\n').at(-1) as string) as { checked: number; bad: string[] };
    expect(result.bad, label).toEqual([]);
    expect(result.checked, label).toBeGreaterThan(600);
  }

  it('default import of util, written as TypeScript', async () => {
    const members = NAMES.map((n) => `  ${n}: (v: unknown): boolean => util.${n}(v),`).join('\n');
    await differential('default', `import util from 'node:util';\nexport const group: Record<string, (v: unknown) => boolean> = {\n${members}\n};\n`, 'x.mts');
  }, 180_000);

  it('named imports, written as TypeScript (isRegExp and isDate need util.types through a new import)', async () => {
    const members = NAMES.map((n) => `  ${n}: (v: unknown): boolean => ${n}(v),`).join('\n');
    await differential('named', `import { ${NAMES.join(', ')} } from 'util';\nexport const group: Record<string, (v: unknown) => boolean> = {\n${members}\n};\n`, 'x.mts');
  }, 180_000);

  it('namespace import, and a call that narrows types', async () => {
    const members = NAMES.map((n) => `  ${n}: (v: unknown): boolean => ns.${n}(v) as boolean,`).join('\n');
    await differential('namespace', `import * as ns from 'util';\nexport const group: Record<string, (v: unknown) => boolean> = {\n${members}\n};\n`, 'x.mts');
  }, 180_000);
});
