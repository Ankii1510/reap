import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { findMarkersIn } from './clutter';
import { isCodePath, LANGUAGES, languageOf, scanComments } from './languages';
import { isTestFile } from './revive';

const tags = (path: string, src: string) => findMarkersIn(path, src).map((m) => `${m.tag}@${m.line}`);

describe('languages', () => {
  it('knows a language from the ending of the path, in any letter case', () => {
    expect(languageOf('src/app.py')?.name).toBe('Python');
    expect(languageOf('main.RS')?.name).toBe('Rust');
    expect(languageOf('a/b/Server.java')?.name).toBe('Java');
    expect(languageOf('x.tsx')?.name).toBe('TypeScript');
    expect(languageOf('Makefile')).toBeNull();
    expect(languageOf('data.json')).toBeNull();
    expect(languageOf('.py')).toBeNull();
  });

  it('leaves out vendored, built and generated code', () => {
    for (const p of ['src/app.py', 'cmd/main.go', 'lib/a.rb', 'src/lib.rs']) expect(isCodePath(p), p).toBe(true);
    for (const p of ['vendor/x/y.go', 'node_modules/a/b.js', 'target/debug/build.rs', '.venv/lib/site.py', 'api/api.pb.go', 'proto/a_pb2.py', 'dist/app.min.js', 'src/generated/model.ts', 'third_party/lib/a.c']) {
      expect(isCodePath(p), p).toBe(false);
    }
  });

  it('recognizes test files of several languages', () => {
    for (const p of ['tests/test_app.py', 'pkg/util_test.go', 'spec/models/user_spec.rb', 'src/test/java/AppTest.java', 'src/Foo.test.ts', 'tests/integration.rs', 'testdata/x.go']) expect(isTestFile(p), p).toBe(true);
    for (const p of ['src/app.py', 'pkg/util.go', 'src/main/java/App.java', 'lib/latest.rb']) expect(isTestFile(p), p).toBe(false);
  });
});

describe('comments by language', () => {
  it('Python: # comments, not strings or docstrings', () => {
    const src = ['x = "# TODO not me"', '# TODO: first', 'def f():', '    """FIXME in a docstring"""', "    s = 'HACK in a string'", '    return 1  # FIXME: real'].join('\n');
    expect(tags('a.py', src)).toEqual(['TODO@2', 'FIXME@6']);
  });

  it('Go: // and /* */, but not a raw string', () => {
    const src = ['package main', 'var s = `// TODO in a raw string', 'FIXME`', '// TODO: real', 'var u = "http://example.com" // HACK: real too', '/* FIXME', ' multi */'].join('\n');
    expect(tags('a.go', src)).toEqual(['TODO@4', 'HACK@5', 'FIXME@6']);
  });

  it('Rust: nested block comments, and a lifetime does not start a string', () => {
    const src = ["fn f<'a>(x: &'a str) -> &'a str { x } // TODO: after a lifetime", '/* outer /* inner TODO */', ' still FIXME */', 'let s = "// HACK in a string";'].join('\n');
    expect(tags('a.rs', src)).toEqual(['TODO@1', 'TODO@2', 'FIXME@3']);
  });

  it('C, Java and C#: URLs in strings and char literals do not start comments', () => {
    const src = ['char c = \'"\'; // TODO: after a quote char', 'String u = "http://a.b/c"; /* FIXME: block */', 'String t = "/* HACK */";'].join('\n');
    for (const p of ['a.c', 'A.java', 'a.cs']) expect(tags(p, src), p).toEqual(['TODO@1', 'FIXME@2']);
  });

  it('Shell: # is a comment only at the start or after a space', () => {
    const src = ['n=${#arr[@]}', 'echo $# args', 'echo "a # TODO in a string"', 'ls # TODO: real', '# FIXME: also real'].join('\n');
    expect(tags('a.sh', src)).toEqual(['TODO@4', 'FIXME@5']);
  });

  it('PHP: # and //, but #[Attribute] is not a comment', () => {
    const src = ['#[Route("/x")] // TODO: after an attribute', '# FIXME: a hash comment', '$s = "# HACK in a string";'].join('\n');
    expect(tags('a.php', src)).toEqual(['TODO@1', 'FIXME@2']);
  });

  it('Lua, SQL and Haskell', () => {
    expect(tags('a.lua', ['--[[ TODO: block', 'still ]]', 'x = 1 -- FIXME: line'].join('\n'))).toEqual(['TODO@1', 'FIXME@3']);
    expect(tags('a.sql', ["select '-- TODO not me';", '-- FIXME: real', '/* HACK */ select 1;'].join('\n'))).toEqual(['FIXME@2', 'HACK@3']);
    expect(tags('a.hs', ['x = 1 -- TODO: real', '{- FIXME {- nested -} still -}'].join('\n'))).toEqual(['TODO@1', 'FIXME@2']);
  });

  it('Ruby and Python text of a comment is shortened to its words', () => {
    expect(findMarkersIn('a.rb', '## TODO:   tidy this  \n')[0]?.text).toBe('TODO:   tidy this');
  });

  it('JavaScript and TypeScript still use the JavaScript tokenizer', () => {
    expect(tags('a.ts', ['const re = /\\/\\/ TODO/;', '// FIXME: real'].join('\n'))).toEqual(['FIXME@2']);
  });

  it('a file of a language that Reap does not know has no comments', () => {
    expect(findMarkersIn('notes.txt', '# TODO: x')).toEqual([]);
  });
});

describe('comment properties', () => {
  /** For each language: how a code line, a string line and a comment line are written. */
  const forms = LANGUAGES.filter((l) => l.syntax !== 'js').map((l) => {
    const syn = l.syntax as Exclude<typeof l.syntax, 'js'>;
    return { name: l.name, ext: l.extensions[0] as string, lineMarker: syn.line[0] as string, quote: syn.quotes[0] as string };
  });

  it('finds a marker in every comment line and in no string line, with the right line numbers', () => {
    const kinds = fc.constantFrom('code', 'string', 'comment') as fc.Arbitrary<'code' | 'string' | 'comment'>;
    const tag = fc.constantFrom('TODO', 'FIXME', 'HACK');
    fc.assert(
      fc.property(fc.constantFrom(...forms), fc.array(fc.tuple(kinds, tag), { minLength: 1, maxLength: 12 }), (form, items) => {
        const lines: string[] = [];
        const expected: string[] = [];
        items.forEach(([kind, t], i) => {
          if (kind === 'code') lines.push(`x${i} = ${i}`);
          else if (kind === 'string') lines.push(`s${i} = ${form.quote}${form.lineMarker} ${t} inside a string${form.quote}`);
          else {
            lines.push(`y${i} = ${i} ${form.lineMarker} ${t}: note ${i}`);
            expected.push(`${t}@${i + 1}`);
          }
        });
        // Shell needs the marker after a space, which the line above has.
        return JSON.stringify(tags(`f.${form.ext}`, lines.join('\n'))) === JSON.stringify(expected);
      }),
      { numRuns: 300 },
    );
  });

  it('never throws, whatever the text and the language', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 400 }), fc.constantFrom(...LANGUAGES.flatMap((l) => l.extensions)), (text, ext) => Array.isArray(findMarkersIn(`f.${ext}`, text))),
      { numRuns: 400 },
    );
    fc.assert(fc.property(fc.string({ maxLength: 400 }), (text) => Array.isArray(scanComments(text, { line: ['//'], block: [['/*', '*/']], quotes: ['"'], nested: true }))));
  });

  it('is fast on a long file', () => {
    const text = `x = 1 # TODO: a\n${'y = "a // b"\n'.repeat(50000)}`;
    const start = Date.now();
    expect(tags('a.py', text)).toEqual(['TODO@1']);
    expect(Date.now() - start).toBeLessThan(3000);
  });
});
