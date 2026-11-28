import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { parseGithubUrl } from './githubUrl';
import { checkPackageJson, isSafeNpmName } from './packageCheck';

const ownerArb = fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9-]{0,20}$/);
const repoArb = fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9._-]{0,30}$/).filter((r) => !r.endsWith('.git'));

describe('parseGithubUrl', () => {
  it('accepts well-formed repo URLs and normalizes them', () => {
    fc.assert(
      fc.property(ownerArb, repoArb, fc.constantFrom('', '/', '.git'), (o, r, suffix) => {
        const res = parseGithubUrl(`https://github.com/${o}/${r}${suffix}`);
        expect(res.ok).toBe(true);
        if (res.ok) expect(res.ref.cloneUrl).toBe(`https://github.com/${o}/${r}.git`);
      }),
    );
  });

  it('rejects other hosts, schemes and credentials', () => {
    for (const bad of [
      'http://github.com/a/b',
      'https://gitlab.com/a/b',
      'https://github.com.evil.com/a/b',
      'https://user:pw@github.com/a/b',
      'git@github.com:a/b.git',
      'file:///etc/passwd',
      'https://github.com/a',
      'https://github.com/a/b/tree/main',
      'https://github.com/a/b?x=1',
      'https://github.com/a/-b',
      'https://github.com/a/..',
      'not a url',
    ]) {
      expect(parseGithubUrl(bad).ok, bad).toBe(false);
    }
  });
});

describe('checkPackageJson', () => {
  it('requires a real test script', () => {
    expect(checkPackageJson({ name: 'x' }, false).ok).toBe(false);
    expect(checkPackageJson({ scripts: { test: '' } }, false).ok).toBe(false);
    expect(checkPackageJson({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }, false).ok).toBe(false);
    expect(checkPackageJson(null, false).ok).toBe(false);
    expect(checkPackageJson([], false).ok).toBe(false);
  });

  it('counts dependencies', () => {
    const r = checkPackageJson(
      { name: 'x', scripts: { test: 'mocha' }, dependencies: { a: '1', b: '2' }, devDependencies: { c: '3' } },
      true,
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.info.dependencyCount).toBe(2);
      expect(r.info.devDependencyCount).toBe(1);
      expect(r.info.hasLockfile).toBe(true);
    }
  });

  it('never throws on arbitrary JSON', () => {
    fc.assert(fc.property(fc.anything(), (v) => { checkPackageJson(v, false); }));
  });
});

describe('isSafeNpmName', () => {
  it('rejects option-like and malformed names', () => {
    for (const bad of ['--registry=evil', '-x', '', 'a b', 'A', '../x', 'a;b']) expect(isSafeNpmName(bad), bad).toBe(false);
    for (const good of ['left-pad', '@scope/pkg', 'a.b_c']) expect(isSafeNpmName(good), good).toBe(true);
  });
});
