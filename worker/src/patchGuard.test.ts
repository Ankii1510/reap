import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { checkPatch, isTestPath } from './patchGuard';

const segment = fc.stringMatching(/^[a-z][a-z0-9_-]{0,8}$/).filter((s) => !['test', 'tests', 'spec', 'specs', 'fixtures'].includes(s));
const ext = fc.constantFrom('js', 'ts', 'mjs', 'cjs', 'jsx', 'tsx');

describe('checkPatch', () => {
  it('rejects any file named *.test.* or *.spec.*', () => {
    fc.assert(
      fc.property(fc.array(segment, { maxLength: 3 }), segment, fc.constantFrom('test', 'spec'), ext, (dirs, name, kind, e) => {
        const path = [...dirs, `${name}.${kind}.${e}`].join('/');
        expect(checkPatch([path]).ok).toBe(false);
      }),
    );
  });

  it('rejects any file inside a test directory', () => {
    fc.assert(
      fc.property(fc.array(segment, { maxLength: 2 }), fc.constantFrom('test', 'tests', '__tests__', 'spec'), segment, ext, (dirs, dir, name, e) => {
        const path = [...dirs, dir, `${name}.${e}`].join('/');
        expect(checkPatch([path]).ok).toBe(false);
      }),
    );
  });

  it('accepts ordinary source files', () => {
    fc.assert(
      fc.property(fc.array(segment, { minLength: 1, maxLength: 3 }), segment, ext, (dirs, name, e) => {
        const path = [...dirs, `${name}.${e}`].join('/');
        expect(checkPatch([path]).ok).toBe(true);
      }),
    );
  });

  it('rejects the whole patch if one file is bad', () => {
    const r = checkPatch(['src/index.js', 'test/index.test.js']);
    expect(r.ok).toBe(false);
    expect(r.rejected.map((x) => x.path)).toEqual(['test/index.test.js']);
  });

  it('rejects traversal, absolute paths and git internals', () => {
    expect(checkPatch(['../outside.js']).ok).toBe(false);
    expect(checkPatch(['/etc/passwd']).ok).toBe(false);
    expect(checkPatch(['.git/config']).ok).toBe(false);
    expect(checkPatch(['src/../../x.js']).ok).toBe(false);
  });

  it('allows package.json and test config files', () => {
    expect(checkPatch(['package.json', 'jest.config.js', '.mocharc.json']).ok).toBe(true);
  });

  it('treats Windows separators like slashes', () => {
    expect(isTestPath('src\\foo.test.js')).toBe(true);
  });
});
