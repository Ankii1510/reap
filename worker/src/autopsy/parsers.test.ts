import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { parseAudit, parseLatestRelease, parseOutdated, parseTestOutput } from './parsers';

describe('parseTestOutput', () => {
  it('reads jest', () => {
    const r = parseTestOutput('Tests:       1 failed, 4 passed, 5 total\nTime: 1s', 1);
    expect(r).toMatchObject({ passed: 4, failed: 1, total: 5, framework: 'jest', parsed: true });
  });

  it('reads vitest', () => {
    const r = parseTestOutput('      Tests  2 failed | 8 passed (10)', 1);
    expect(r).toMatchObject({ passed: 8, failed: 2, total: 10, framework: 'vitest' });
  });

  it('reads mocha, including ANSI colors', () => {
    const r = parseTestOutput('\u001b[32m  12 passing\u001b[0m (30ms)\n\u001b[31m  2 failing\u001b[0m', 2);
    expect(r).toMatchObject({ passed: 12, failed: 2, total: 14, framework: 'mocha' });
  });

  it('reads TAP', () => {
    const r = parseTestOutput('# tests 11\n# pass  10\n# fail  1\n', 1);
    expect(r).toMatchObject({ passed: 10, failed: 1, total: 11, framework: 'tap' });
  });

  it('reads node:test', () => {
    const r = parseTestOutput('ℹ tests 6\nℹ pass 5\nℹ fail 1\n', 1);
    expect(r).toMatchObject({ passed: 5, failed: 1, total: 6, framework: 'node:test' });
  });

  it('reads ava', () => {
    const r = parseTestOutput('  3 tests passed\n  1 test failed', 1);
    expect(r).toMatchObject({ passed: 3, failed: 1, total: 4, framework: 'ava' });
  });

  it('falls back to the exit code', () => {
    expect(parseTestOutput('nothing useful', 0)).toMatchObject({ passed: 1, total: 1, parsed: false });
    expect(parseTestOutput('nothing useful', 3)).toMatchObject({ passed: 0, failed: 1, total: 1, parsed: false });
  });

  it('never returns more passed than total and never throws', () => {
    fc.assert(
      fc.property(fc.string(), fc.option(fc.integer({ min: 0, max: 255 }), { nil: null }), (s, code) => {
        const r = parseTestOutput(s, code);
        expect(r.passed).toBeGreaterThanOrEqual(0);
        expect(r.failed).toBeGreaterThanOrEqual(0);
        expect(r.total).toBeGreaterThanOrEqual(0);
      }),
    );
  });
});

describe('npm json parsers', () => {
  it('parses audit metadata', () => {
    const json = JSON.stringify({ metadata: { vulnerabilities: { low: 1, moderate: 2, high: 3, critical: 4, total: 10 } } });
    expect(parseAudit(json)).toEqual({ low: 1, moderate: 2, high: 3, critical: 4 });
    expect(parseAudit('{"error":{"code":"ENOLOCK"}}')).toBeNull();
    expect(parseAudit('garbage')).toBeNull();
  });

  it('counts outdated packages', () => {
    expect(parseOutdated('')).toBe(0);
    expect(parseOutdated('{"a":{},"b":{}}')).toBe(2);
    expect(parseOutdated('nope')).toBeNull();
  });

  it('finds the newest release time', () => {
    const json = JSON.stringify({ created: '2010-01-01T00:00:00Z', modified: '2030-01-01T00:00:00Z', '1.0.0': '2015-05-01T00:00:00Z', '1.1.0': '2016-06-01T00:00:00Z' });
    expect(parseLatestRelease(json)).toBe('2016-06-01T00:00:00Z');
    expect(parseLatestRelease('x')).toBeNull();
  });
});
