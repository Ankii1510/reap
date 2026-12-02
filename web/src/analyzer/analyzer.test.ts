import { execFileSync } from 'node:child_process';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SAMPLES } from '../samples';
import { analyze } from './analyze';
import { toChecklist } from './checklist';
import { countLines, findMarkers } from './clutter';
import { shellQuote } from './commands';
import { minVersion, readDependencies } from './deps';
import { buildImportGraph, findEntryPoints, findUnreachable, reachableFrom, type ImportGraph } from './graph';
import { extractSpecifiers, packageOf } from './imports';
import { parseRepoUrl } from './github';
import { joinPath, parseTsconfig, resolveImport } from './resolve';
import { tokenize } from './tokenizer';

const noNetwork = () => Promise.reject(new Error('offline'));

describe('import extraction', () => {
  it('reads every form of import', () => {
    const src = `
      import a from './a';
      import { b, c as d } from "./b";
      import * as e from './e';
      import type { T } from './types';
      import './side-effect';
      export * from './re-export';
      export { x } from './x';
      const f = require('./f');
      const g = await import('./g');
      import h = require('./h');
    `;
    expect(extractSpecifiers(src)).toEqual(['./a', './b', './e', './types', './side-effect', './re-export', './x', './f', './g', './h']);
  });

  it('ignores imports inside comments, strings and templates', () => {
    const src = [
      "// import a from './in-line-comment';",
      "/* import b from './in-block-comment'; */",
      "const s = \"import c from './in-string'\";",
      "const t = `import d from './in-template'`;",
      "const u = `${require('./in-interpolation')}`;",
      "import real from './real';",
    ].join('\n');
    expect(extractSpecifiers(src)).toEqual(['./real']);
  });

  it('does not treat member calls or import.meta as imports', () => {
    expect(extractSpecifiers("foo.require('./no'); const u = import.meta.url; obj.import('./no2');")).toEqual([]);
  });

  it('survives text that is not code', () => {
    fc.assert(fc.property(fc.string({ maxLength: 400 }), (s) => Array.isArray(extractSpecifiers(s))));
  });

  it('finds every specifier of generated import statements, whatever the quote or form', () => {
    const spec = fc.stringMatching(/^[a-z][a-z0-9/_-]{0,12}$/);
    const form = fc.constantFrom(
      (s: string) => `import x from '${s}';`,
      (s: string) => `import { a, b as c } from "${s}";`,
      (s: string) => `import '${s}';`,
      (s: string) => `export * from '${s}';`,
      (s: string) => `const m = require("${s}");`,
      (s: string) => `const m = await import('${s}');`,
    );
    fc.assert(
      fc.property(fc.array(fc.tuple(spec, form), { minLength: 1, maxLength: 8 }), (items) => {
        const src = items.map(([s, f]) => f(s)).join('\n');
        const found = new Set(extractSpecifiers(src));
        return items.every(([s]) => found.has(s));
      }),
    );
  });

  it('finds no specifier of statements that sit inside a comment', () => {
    const spec = fc.stringMatching(/^[a-z][a-z0-9]{0,10}$/);
    fc.assert(
      fc.property(fc.array(spec, { minLength: 1, maxLength: 6 }), (names) => {
        const src = names.map((n) => `// import x from '${n}';\n/* require('${n}') */`).join('\n');
        return extractSpecifiers(src).length === 0;
      }),
    );
  });

  it('names the package behind a specifier', () => {
    expect(packageOf('lodash/fp')).toBe('lodash');
    expect(packageOf('@scope/pkg/deep')).toBe('@scope/pkg');
    expect(packageOf('./local')).toBeNull();
    expect(packageOf('node:fs')).toBeNull();
  });
});

describe('tokenizer', () => {
  it('keeps going after an apostrophe in JSX text', () => {
    expect(extractSpecifiers("const a = <p>Don't</p>;\nimport b from './b';")).toEqual(['./b']);
  });

  it('does not take a regex literal for the start of a string', () => {
    expect(extractSpecifiers("const r = /['\"]/g;\nimport b from './b';")).toEqual(['./b']);
  });

  it('reports comments with their offsets', () => {
    const src = 'a // one\nb /* two */';
    const { comments } = tokenize(src);
    expect(comments.map((c) => src.slice(c.offset, c.offset + c.text.length))).toEqual([' one', ' two ']);
  });
});

describe('path resolution', () => {
  const files = new Set(['src/a.ts', 'src/b.tsx', 'src/dir/index.ts', 'src/util.ts', 'lib/x.js']);
  const ctx = { files };

  it('resolves extensions, index files and .js written for .ts', () => {
    expect(resolveImport('src/a.ts', './b', ctx)).toBe('src/b.tsx');
    expect(resolveImport('src/a.ts', './dir', ctx)).toBe('src/dir/index.ts');
    expect(resolveImport('src/a.ts', './util.js', ctx)).toBe('src/util.ts');
    expect(resolveImport('src/dir/index.ts', '../a', ctx)).toBe('src/a.ts');
    expect(resolveImport('src/a.ts', '../lib/x', ctx)).toBe('lib/x.js');
  });

  it('returns null for packages, missing files and paths above the root', () => {
    expect(resolveImport('src/a.ts', 'react', ctx)).toBeNull();
    expect(resolveImport('src/a.ts', './missing', ctx)).toBeNull();
    expect(resolveImport('a.ts', '../../x', ctx)).toBeNull();
  });

  it('follows tsconfig paths, including a commented tsconfig', () => {
    const { aliases, baseUrl } = parseTsconfig('{ // c\n "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["src/*"], }, }, }');
    expect(resolveImport('src/dir/index.ts', '@/util', { files, aliases, baseUrl })).toBe('src/util.ts');
    expect(parseTsconfig('not json').aliases).toEqual([]);
  });

  it('joins paths without escaping the root', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom('a', 'b', '..', '.', ''), { maxLength: 8 }), (parts) => {
        const r = joinPath('x/y', parts.join('/'));
        return r === null || (!r.startsWith('/') && !r.split('/').includes('..'));
      }),
    );
  });
});

describe('unused file detection', () => {
  /** A random import graph over files f0..f(n-1), with f0 as the only entry. */
  const graphArb = fc.integer({ min: 1, max: 12 }).chain((n) =>
    fc.array(fc.tuple(fc.nat(n - 1), fc.nat(n - 1)), { maxLength: 40 }).map((edges) => {
      const graph: ImportGraph = new Map();
      for (let i = 0; i < n; i++) graph.set(`f${i}`, new Set());
      for (const [a, b] of edges) if (a !== b) graph.get(`f${a}`)?.add(`f${b}`);
      return graph;
    }),
  );

  it('flags exactly the files that no path from an entry reaches', () => {
    fc.assert(
      fc.property(graphArb, (graph) => {
        const unused = new Set(findUnreachable(graph, new Set(['f0'])));
        const reached = reachableFrom(graph, ['f0']);
        return [...graph.keys()].every((f) => unused.has(f) === !reached.has(f)) && !unused.has('f0');
      }),
    );
  });

  it('never flags a file that an entry imports directly', () => {
    fc.assert(
      fc.property(graphArb, (graph) => {
        const unused = new Set(findUnreachable(graph, new Set(['f0'])));
        return [...(graph.get('f0') ?? [])].every((t) => !unused.has(t));
      }),
    );
  });

  it('flags fewer files when an import is added, and more when an entry is removed', () => {
    fc.assert(
      fc.property(graphArb, fc.nat(11), fc.nat(11), (graph, a, b) => {
        const before = new Set(findUnreachable(graph, new Set(['f0'])));
        const more: ImportGraph = new Map([...graph].map(([k, v]) => [k, new Set(v)]));
        const from = `f${a % graph.size}`;
        more.get(from)?.add(`f${b % graph.size}`);
        const after = new Set(findUnreachable(more, new Set(['f0'])));
        const noEntry = new Set(findUnreachable(graph, new Set()));
        return [...after].every((f) => before.has(f)) && [...before].every((f) => noEntry.has(f));
      }),
    );
  });

  it('terminates on cycles', () => {
    const graph: ImportGraph = new Map([
      ['a', new Set(['b'])],
      ['b', new Set(['a'])],
      ['c', new Set(['c'])],
    ]);
    expect(findUnreachable(graph, new Set(['a']))).toEqual(['c']);
  });

  it('builds the graph from source text and keeps entry conventions', () => {
    const sources = new Map([
      ['src/index.ts', "import './used';"],
      ['src/used.ts', "export * from './deep/index';"],
      ['src/deep/index.ts', ''],
      ['src/dead.ts', "import './deader';"],
      ['src/deader.ts', ''],
      ['src/thing.test.ts', "import './tested';"],
      ['src/tested.ts', ''],
      ['vite.config.ts', ''],
      ['types.d.ts', ''],
    ]);
    const graph = buildImportGraph(sources, { files: new Set(sources.keys()) });
    const entries = findEntryPoints([...sources.keys()], undefined);
    expect(findUnreachable(graph, entries)).toEqual(['src/dead.ts', 'src/deader.ts']);
  });

  it('uses package.json main, bin and scripts as entries, and maps dist back to src', () => {
    const files = new Set(['src/lib.ts', 'src/cli.ts', 'tools/seed.js', 'src/other.ts']);
    const pkg = JSON.stringify({ main: 'dist/lib.js', bin: { x: './src/cli.ts' }, scripts: { seed: 'node tools/seed.js --fast' } });
    const entries = findEntryPoints([...files], pkg);
    expect(entries.has('src/lib.ts')).toBe(true);
    expect(entries.has('src/cli.ts')).toBe(true);
    expect(entries.has('tools/seed.js')).toBe(true);
    expect(entries.has('src/other.ts')).toBe(false);
  });
});

describe('oversized files and comments', () => {
  it('counts lines the way an editor does', () => {
    expect(countLines('')).toBe(0);
    expect(countLines('a')).toBe(1);
    expect(countLines('a\n')).toBe(1);
    expect(countLines('a\nb')).toBe(2);
    expect(countLines('\n\n')).toBe(2);
  });

  it('counts n generated lines as n', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 600 }), fc.boolean(), (n, trailing) => {
        const text = Array.from({ length: n }, (_, i) => `l${i}`).join('\n') + (trailing ? '\n' : '');
        return countLines(text) === n;
      }),
    );
  });

  it('finds markers only in comments, with the right line', () => {
    const src = ['const a = "TODO not me";', '// TODO: first', 'code();', '/*', ' * FIXME second', ' */', 'const b = 1; // HACK third', '// TODOS and FIXMEs are not markers'].join('\n');
    const found = findMarkers(src).map((m) => [m.tag, m.line]);
    expect(found).toEqual([
      ['TODO', 2],
      ['FIXME', 5],
      ['HACK', 7],
    ]);
  });
});

describe('dependencies', () => {
  it('reads the lowest version of a range', () => {
    expect(minVersion('^1.2.3')).toBe('1.2.3');
    expect(minVersion('~4.17')).toBe('4.17.0');
    expect(minVersion('>=2')).toBe('2.0.0');
    expect(minVersion('1.x')).toBe('1.0.0');
    expect(minVersion('latest')).toBeNull();
    expect(minVersion('github:user/repo')).toBeNull();
    expect(minVersion('workspace:*')).toBeNull();
  });

  it('prefers the lockfile', () => {
    const pkg = JSON.stringify({ dependencies: { a: '^1.0.0', b: 'latest' }, devDependencies: { c: '~2.1.0' } });
    const lock = JSON.stringify({ packages: { '': {}, 'node_modules/a': { version: '1.4.2' }, 'node_modules/a/node_modules/z': { version: '9.9.9' } } });
    expect(readDependencies(pkg, lock)).toEqual([
      { ecosystem: 'npm', name: 'a', version: '1.4.2', locked: true },
      { ecosystem: 'npm', name: 'c', version: '2.1.0', locked: false },
    ]);
  });

  it('ignores package names that could be abused in a command', () => {
    const pkg = JSON.stringify({ dependencies: { 'x; rm -rf /': '1.0.0', 'good-name': '1.0.0' } });
    expect(readDependencies(pkg).map((d) => d.name)).toEqual(['good-name']);
  });
});

describe('copyable commands', () => {
  it('reads back as exactly one word with the same text', () => {
    const text = fc.string({ maxLength: 40 }).filter((s) => !s.includes('\0'));
    fc.assert(
      fc.property(text, (s) => {
        const out = execFileSync('sh', ['-c', `printf %s ${shellQuote(s)}`], { encoding: 'utf8' });
        return out === s;
      }),
      { numRuns: 60 },
    );
  });

  it('quotes hostile file names', () => {
    expect(shellQuote("a b'; rm -rf ~ #.ts")).toBe(`'a b'\\''; rm -rf ~ #.ts'`);
    expect(shellQuote('src/ok-file.ts')).toBe('src/ok-file.ts');
  });
});

describe('GitHub addresses', () => {
  it('accepts the usual forms', () => {
    expect(parseRepoUrl('https://github.com/facebook/react')).toEqual({ owner: 'facebook', repo: 'react' });
    expect(parseRepoUrl('https://github.com/a/b.git')).toEqual({ owner: 'a', repo: 'b' });
    expect(parseRepoUrl('github.com/a/b/tree/main/src')).toEqual({ owner: 'a', repo: 'b' });
    expect(parseRepoUrl('a/b')).toEqual({ owner: 'a', repo: 'b' });
    expect(parseRepoUrl('http://www.github.com/a/b/')).toEqual({ owner: 'a', repo: 'b' });
  });

  it('rejects everything else', () => {
    for (const bad of ['', 'nope', 'https://gitlab.com/a/b', 'git@github.com:a/b.git', 'https://github.com/a', 'https://github.com/../b', 'a/b c', 'javascript:alert(1)']) {
      expect(parseRepoUrl(bad), bad).toBeNull();
    }
  });
});

describe('whole scan of the sample repositories', () => {
  const run = (id: string, vulnerable: string[] = []) =>
    analyze(SAMPLES.find((s) => s.id === id)!.snapshot(), {
      now: new Date('2026-11-27'),
      fetch: vulnerable.length === 0 ? noNetwork : async (url, init) => {
        if (url.endsWith('/querybatch')) {
          const { queries } = JSON.parse(String(init?.body)) as { queries: { package: { name: string } }[] };
          return Response.json({ results: queries.map((q) => (vulnerable.includes(q.package.name) ? { vulns: [{ id: 'GHSA-test' }] } : {})) });
        }
        return Response.json({ summary: 'Test advisory', database_specific: { severity: 'HIGH' } });
      },
    });

  it('finds the dead files, the big file and the old comments of the Express sample', async () => {
    const r = await run('haunted-express', ['lodash', 'minimist']);
    const byKind = (k: string) => r.findings.filter((f) => f.kind === k).map((f) => f.path ?? f.title);
    expect(byKind('unused-file')).toEqual(['src/helpers/oldLogger.js', 'src/utils/legacyAuth.js']);
    expect(byKind('oversized-file')).toEqual(['src/db/queries.js']);
    expect(byKind('vulnerable-dependency')).toEqual(['lodash@4.17.15', 'minimist@1.2.0']);
    expect(r.findings.filter((f) => f.kind === 'old-comment').map((f) => `${f.path}:${f.line}`)).toEqual(['src/db/queries.js:1', 'src/routes/users.js:4', 'src/utils/format.js:1']);
    expect(r.notes).toEqual([]);
  });

  it('follows tsconfig aliases in the React sample', async () => {
    const r = await run('crypt-react');
    expect(r.findings.filter((f) => f.kind === 'unused-file').map((f) => f.path)).toEqual(['src/components/OldBanner.tsx', 'src/hooks/useLegacyStore.ts', 'src/utils/dates.ts']);
    expect(r.findings.filter((f) => f.kind === 'oversized-file').map((f) => f.path)).toEqual(['src/pages/Dashboard.tsx']);
  });

  it('treats bin and main of package.json as entries in the CLI sample', async () => {
    const r = await run('bone-cli');
    expect(r.findings.filter((f) => f.kind === 'unused-file').map((f) => f.path)).toEqual(['lib/compat/index.js', 'lib/compat/node8.js', 'lib/old-parser.js']);
  });

  it('says so when OSV.dev cannot be reached, and still lists the rest', async () => {
    const r = await run('haunted-express');
    expect(r.findings.some((f) => f.kind === 'vulnerable-dependency')).toBe(false);
    expect(r.notes.join(' ')).toMatch(/OSV\.dev/);
    expect(r.findings.length).toBeGreaterThan(0);
  });

  it('writes a checklist with a command for every item', async () => {
    const r = await run('haunted-express', ['lodash']);
    const md = toChecklist(r, new Date('2026-11-27'));
    expect(md).toContain('# Cleanup checklist for sample/haunted-express');
    expect(md).toContain('git rm -- src/utils/legacyAuth.js');
    expect(md).toContain('npm uninstall lodash');
    expect(md.match(/- \[ \]/g)?.length).toBe(r.findings.length);
  });
});

describe('repositories with several packages', () => {
  const files = new Map([
    ['package.json', '{"workspaces":["web","worker","shared"]}'],
    ['web/package.json', '{"name":"web"}'],
    ['web/tsconfig.json', '{"compilerOptions":{"paths":{"@/*":["./*"]}}}'],
    ['web/app/page.tsx', "import { Card } from '@/components/Card';\nexport default Card;\n"],
    ['web/components/Card.tsx', "import { util } from '@/src/util';\nexport const Card = util;\n"],
    ['web/src/util/index.ts', 'export const util = 1;\n'],
    ['web/components/Dead.tsx', 'export const Dead = 1;\n'],
    ['worker/package.json', '{"name":"worker","scripts":{"start":"tsx watch src/server.ts"}}'],
    ['worker/src/server.ts', "import './routes';\n"],
    ['worker/src/routes.ts', 'export {};\n'],
    ['worker/src/orphan.ts', 'export {};\n'],
    ['shared/package.json', '{"name":"shared","main":"src/index.ts","exports":{".":"./src/index.ts","./extra":"./src/extra.ts"}}'],
    ['shared/src/index.ts', 'export {};\n'],
    ['shared/src/extra.ts', 'export {};\n'],
  ]);
  const snapshot = () => ({
    name: 'mono',
    paths: [...files.keys()],
    sources: new Map([...files].filter(([p]) => /\.tsx?$/.test(p))),
    packageJson: files.get('package.json'),
    packageJsons: new Map([['web', files.get('web/package.json')!], ['worker', files.get('worker/package.json')!], ['shared', files.get('shared/package.json')!]]),
    tsconfigs: new Map([['web', files.get('web/tsconfig.json')!]]),
    skippedFiles: 0,
    lastChanged: () => Promise.resolve(null),
  });

  it('judges conventions, scripts and path aliases per package', async () => {
    const r = await analyze(snapshot(), { fetch: noNetwork });
    expect(r.findings.filter((f) => f.kind === 'unused-file').map((f) => f.path)).toEqual(['web/components/Dead.tsx', 'worker/src/orphan.ts']);
  });

  it('flags every file when the packages are not known (the old behavior), which is what the fix prevents', async () => {
    const r = await analyze({ ...snapshot(), packageJsons: undefined, tsconfigs: undefined }, { fetch: noNetwork });
    expect(r.findings.filter((f) => f.kind === 'unused-file').length).toBeGreaterThan(2);
  });
});

describe('repositories without any source file that Reap reads', () => {
  const snap = (extra: Partial<Parameters<typeof analyze>[0]> = {}) => ({
    name: 'other/python',
    paths: ['README.md', 'LICENSE', 'docs/index.html', 'Makefile'],
    sources: new Map<string, string>(),
    skippedFiles: 0,
    lastChanged: () => Promise.resolve(null),
    ...extra,
  });

  it('says that there was nothing to read, and that an empty result is not a clean bill of health', async () => {
    const r = await analyze(snap(), { fetch: noNetwork });
    expect(r.findings).toEqual([]);
    expect(r.stats.sourceFiles).toBe(0);
    expect(r.notes).toHaveLength(1);
    expect(r.notes[0]).toMatch(/No source files in a language that Reap reads were found among the 4 files/);
    expect(r.notes[0]).toMatch(/does not mean that the repository is clean/);
  });

  it('does not say it when the JavaScript files were only too large to read', async () => {
    const r = await analyze(snap({ skippedFiles: 3 }), { fetch: noNetwork });
    expect(r.notes.join(' ')).not.toMatch(/No source files in a language/);
    expect(r.notes.join(' ')).toMatch(/too large or too many/);
  });

  it('does not say it for a repository that has JavaScript', async () => {
    const r = await analyze(snap({ sources: new Map([['a.js', 'x\n']]), paths: ['a.js'] }), { fetch: noNetwork });
    expect(r.notes.join(' ')).not.toMatch(/No source files in a language/);
  });
});
