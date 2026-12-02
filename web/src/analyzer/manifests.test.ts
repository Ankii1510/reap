import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { analyze } from './analyze';
import { vulnerableDependencyCommand } from './commands';
import type { Ecosystem } from './deps';
import { isManifestPath, NAME_PATTERN, parseManifest, readManifests } from './manifests';
import { findVulnerable } from './osv';

const names = (path: string, text: string) => parseManifest(path, text).map((d) => `${d.ecosystem}:${d.name}@${d.version}`);

describe('manifests: which files count', () => {
  it('recognizes dependency files of each ecosystem, and ignores vendored ones', () => {
    for (const p of ['requirements.txt', 'api/requirements-dev.txt', 'requirements/base.txt', 'poetry.lock', 'Pipfile.lock', 'Cargo.lock', 'go.mod', 'Gemfile.lock', 'composer.lock', 'pom.xml', 'svc/go.mod']) expect(isManifestPath(p), p).toBe(true);
    for (const p of ['package.json', 'go.sum', 'README.md', 'vendor/x/go.mod', 'node_modules/a/pom.xml', '.venv/requirements.txt', 'target/pom.xml']) expect(isManifestPath(p), p).toBe(false);
  });
});

describe('manifests: Python', () => {
  it('reads pinned requirements, with extras, markers, comments and hashes, and normalizes names', () => {
    const text = [
      '# production',
      'Requests==2.19.0',
      'Django[argon2] == 2.0  # old',
      'python_dateutil===2.8.2 ; python_version >= "3"',
      'pyyaml==5.1 --hash=sha256:abc',
      'flask>=1.0',
      'numpy',
      '-r other.txt',
      '-e .',
      'git+https://github.com/a/b.git#egg=b',
      'pkg @ https://example.com/pkg.whl',
      'bad name==1.0',
      'x; rm -rf /==1.0',
    ].join('\n');
    expect(names('requirements.txt', text)).toEqual(['PyPI:requests@2.19.0', 'PyPI:django@2.0', 'PyPI:python-dateutil@2.8.2', 'PyPI:pyyaml@5.1']);
  });

  it('reads poetry.lock and Pipfile.lock', () => {
    expect(names('poetry.lock', '[[package]]\nname = "Flask"\nversion = "1.0.2"\n\n[[package]]\nname = "jinja2"\nversion = "2.10"\n')).toEqual(['PyPI:flask@1.0.2', 'PyPI:jinja2@2.10']);
    expect(names('Pipfile.lock', JSON.stringify({ default: { requests: { version: '==2.19.0' }, local: { path: '.' } }, develop: { pytest: { version: '==5.0.0' } } }))).toEqual(['PyPI:requests@2.19.0', 'PyPI:pytest@5.0.0']);
    expect(names('Pipfile.lock', 'not json')).toEqual([]);
  });
});

describe('manifests: other ecosystems', () => {
  it('Cargo.lock: only crates from the registry, not the project itself', () => {
    const text = '[[package]]\nname = "myapp"\nversion = "0.1.0"\n\n[[package]]\nname = "smallvec"\nversion = "0.6.0"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\n\n[[package]]\nname = "gitdep"\nversion = "1.0.0"\nsource = "git+https://github.com/a/b"\n';
    expect(names('Cargo.lock', text)).toEqual(['crates.io:smallvec@0.6.0']);
  });

  it('go.mod: a require block, single requires and comments', () => {
    const text = 'module example.com/app\n\ngo 1.21\n\nrequire (\n\tgolang.org/x/text v0.3.0 // indirect\n\tgithub.com/gin-gonic/gin v1.6.0\n)\n\nrequire github.com/pkg/errors v0.9.1\nreplace a => b v1.0.0\n';
    expect(names('go.mod', text)).toEqual(['Go:golang.org/x/text@0.3.0', 'Go:github.com/gin-gonic/gin@1.6.0', 'Go:github.com/pkg/errors@0.9.1']);
  });

  it('Gemfile.lock: gems under specs, without their requirements or platform suffix', () => {
    const text = 'GEM\n  remote: https://rubygems.org/\n  specs:\n    nokogiri (1.8.0)\n      mini_portile2 (~> 2.3.0)\n    nokogiri (1.8.0-x86_64-linux)\n    rack (2.0.1)\n\nPLATFORMS\n  ruby\n\nDEPENDENCIES\n  rack\n';
    expect(names('Gemfile.lock', text)).toEqual(['RubyGems:nokogiri@1.8.0', 'RubyGems:nokogiri@1.8.0', 'RubyGems:rack@2.0.1']);
    expect(readManifests(new Map([['Gemfile.lock', text]])).map((d) => d.name)).toEqual(['nokogiri', 'rack']); // duplicates are dropped
  });

  it('composer.lock: packages and dev packages, without a leading v', () => {
    const text = JSON.stringify({ packages: [{ name: 'laravel/framework', version: 'v5.5.0' }], 'packages-dev': [{ name: 'phpunit/phpunit', version: '6.5.0' }, { name: 'bad name', version: '1.0.0' }] });
    expect(names('composer.lock', text)).toEqual(['Packagist:laravel/framework@5.5.0', 'Packagist:phpunit/phpunit@6.5.0']);
  });

  it('pom.xml: literal versions only', () => {
    const text = '<project><dependencies><dependency><groupId>org.apache.logging.log4j</groupId><artifactId>log4j-core</artifactId><version>2.14.1</version></dependency><dependency><groupId>a</groupId><artifactId>b</artifactId><version>${b.version}</version></dependency><dependency><groupId>c</groupId><artifactId>d</artifactId></dependency></dependencies></project>';
    expect(names('pom.xml', text)).toEqual(['Maven:org.apache.logging.log4j:log4j-core@2.14.1']);
  });

  it('never throws, and never returns a name that is not safe to put in a command', () => {
    const files = ['requirements.txt', 'poetry.lock', 'Pipfile.lock', 'Cargo.lock', 'go.mod', 'Gemfile.lock', 'composer.lock', 'pom.xml'];
    fc.assert(
      fc.property(fc.string({ maxLength: 400 }), fc.constantFrom(...files), (text, file) => {
        for (const d of parseManifest(file, text)) if (!NAME_PATTERN[d.ecosystem].test(d.name)) return false;
        return true;
      }),
      { numRuns: 300 },
    );
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.stringMatching(/^[A-Za-z][A-Za-z0-9._-]{0,10}$/), fc.stringMatching(/^[0-9](\.[0-9]{1,2}){1,2}$/)), { maxLength: 10 }), (pairs) => {
        const got = names('requirements.txt', pairs.map(([n, v]) => `${n}==${v}`).join('\n'));
        return got.length === pairs.length;
      }),
    );
  });
});

describe('vulnerable dependency commands', () => {
  const cases: [Ecosystem, string, RegExp, RegExp][] = [
    ['npm', 'lodash', /^npm uninstall lodash$/, /^npm install lodash@latest$/],
    ['PyPI', 'requests', /^pip uninstall requests$/, /^pip install --upgrade requests$/],
    ['crates.io', 'smallvec', /^cargo remove smallvec$/, /^cargo update -p smallvec$/],
    ['Go', 'golang.org/x/text', /^go get 'golang.org\/x\/text@none'$|^go get golang.org\/x\/text@none$/, /^go get -u golang.org\/x\/text$/],
    ['RubyGems', 'nokogiri', /^bundle remove nokogiri$/, /^bundle update nokogiri$/],
    ['Packagist', 'laravel/framework', /^composer remove laravel\/framework$/, /^composer update laravel\/framework$/],
  ];
  for (const [eco, name, a, b] of cases) {
    it(`${eco}`, () => {
      const c = vulnerableDependencyCommand(name, eco);
      expect(c.command).toMatch(a);
      expect(c.altCommand).toMatch(b);
    });
  }

  it('Maven: shows what brings the artifact in, and quotes the argument', () => {
    const c = vulnerableDependencyCommand('org.apache.logging.log4j:log4j-core', 'Maven');
    expect(c.command).toContain('mvn dependency:tree');
    expect(c.command).toContain('-Dincludes=org.apache.logging.log4j:log4j-core');
  });
});

describe('OSV with several ecosystems', () => {
  it('sends the ecosystem of each dependency and keeps them apart', async () => {
    const sent: unknown[] = [];
    const fetchFn = async (url: string, init?: RequestInit) => {
      if (url.endsWith('/querybatch')) {
        const body = JSON.parse(String(init?.body)) as { queries: { package: { name: string; ecosystem: string }; version: string }[] };
        sent.push(...body.queries);
        return Response.json({ results: body.queries.map((q) => (q.package.ecosystem === 'PyPI' ? { vulns: [{ id: 'PYSEC-1' }] } : {})) });
      }
      return Response.json({ summary: 'A test advisory' });
    };
    const out = await findVulnerable(
      [
        { ecosystem: 'npm', name: 'requests', version: '1.0.0', locked: true },
        { ecosystem: 'PyPI', name: 'requests', version: '2.19.0', locked: true },
        { ecosystem: 'crates.io', name: 'smallvec', version: '0.6.0', locked: true },
      ],
      fetchFn,
    );
    expect(sent).toEqual([
      { package: { name: 'requests', ecosystem: 'npm' }, version: '1.0.0' },
      { package: { name: 'requests', ecosystem: 'PyPI' }, version: '2.19.0' },
      { package: { name: 'smallvec', ecosystem: 'crates.io' }, version: '0.6.0' },
    ]);
    expect(out.map((v) => `${v.dependency.ecosystem}:${v.dependency.name}`)).toEqual(['PyPI:requests']);
  });
});

describe('a scan of a repository in another language', () => {
  const big = Array.from({ length: 450 }, (_, i) => `x${i} = ${i}`).join('\n');
  const files = new Map([
    ['app/main.py', `# TODO: split this file\n${big}\n`],
    ['app/util.py', 'def f():\n    """TODO inside a docstring"""\n    return "# FIXME in a string"  # HACK: real\n'],
    ['app/test_main.py', `${big}\n# TODO: a test may be long and untidy\n`],
    ['.venv/lib/site.py', `${big}\n# TODO: vendored\n`],
    ['cmd/server.go', '// FIXME: old\npackage main\n'],
    ['requirements.txt', 'requests==2.19.0\nflask>=1.0\n'],
  ]);
  const snapshot = () => ({
    name: 'other/polyglot',
    paths: [...files.keys()],
    sources: new Map([...files].filter(([p]) => /\.(py|go)$/.test(p))),
    manifests: new Map([['requirements.txt', files.get('requirements.txt') as string]]),
    skippedFiles: 0,
    lastChanged: () => Promise.resolve(new Date('2019-01-01')),
  });
  const osvFetch = async (url: string, init?: RequestInit) => {
    if (url.endsWith('/querybatch')) {
      const { queries } = JSON.parse(String(init?.body)) as { queries: { package: { name: string } }[] };
      return Response.json({ results: queries.map((q) => (q.package.name === 'requests' ? { vulns: [{ id: 'PYSEC-2018-28' }] } : {})) });
    }
    return Response.json({ summary: 'Session fixation', database_specific: { severity: 'MODERATE' } });
  };

  it('finds long files, old comments and vulnerable dependencies in Python and Go, and skips long test files and vendored code', async () => {
    const r = await analyze(snapshot(), { fetch: osvFetch, now: new Date('2026-12-01') });
    const by = (k: string) => r.findings.filter((f) => f.kind === k).map((f) => `${f.path ?? f.title}${f.line ? `:${f.line}` : ''}`);
    expect(by('oversized-file')).toEqual(['app/main.py']);
    expect(by('old-comment')).toEqual(['app/main.py:1', 'app/test_main.py:451', 'app/util.py:3', 'cmd/server.go:1']);
    expect(by('vulnerable-dependency')).toEqual(['requests@2.19.0']);
    expect(by('unused-file')).toEqual([]);
    const zombie = r.findings.find((f) => f.kind === 'vulnerable-dependency');
    expect(zombie?.command).toBe('pip uninstall requests');
    expect(zombie?.reason).toContain('PYSEC-2018-28');
    expect(r.stats.languages).toEqual({ Python: 3, Go: 1 });
    expect(r.stats.dependencies).toBe(1);
  });

  it('says that unused files are found only in JavaScript and TypeScript', async () => {
    const r = await analyze(snapshot(), { fetch: osvFetch, now: new Date('2026-12-01') });
    expect(r.notes.join(' ')).toMatch(/Unused files are found only in JavaScript and TypeScript/);
  });

  it('a repository with only a dependency file is still scanned', async () => {
    const r = await analyze({ ...snapshot(), sources: new Map(), paths: ['requirements.txt'] }, { fetch: osvFetch, now: new Date('2026-12-01') });
    expect(r.findings.map((f) => f.kind)).toEqual(['vulnerable-dependency']);
    expect(r.notes.join(' ')).not.toMatch(/No source files/);
  });
});
