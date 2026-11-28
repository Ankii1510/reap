import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { VerificationResult } from '@necromancer/shared';
import type { Measurement } from '../autopsy/measure';
import { buildReport, cell, type ReportInput } from './report';

const meas = (over: Partial<Measurement> = {}, total = 50): Measurement => ({
  installOk: true,
  installCommand: 'npm ci',
  tests: { passed: 3, failed: 2, total: 5, parsed: true, framework: 'mocha', exitCode: 1, timedOut: false, outputTail: '' },
  audit: { critical: 1, high: 2, moderate: 0, low: 0 },
  outdated: 4,
  totalDeps: 10,
  nodeCompatible: false,
  score: { total, tests: 24, vulnerabilities: 10, outdated: 6, nodeCompat: 0, freshness: 0 },
  ...over,
});

const verification = (over: Partial<VerificationResult> = {}): VerificationResult => ({
  status: 'verified', safe: true, reasons: ['All 336 checked calls gave the same result as the original (both run on Node 22). No export was removed.'],
  baseline: 'Node 22', revivedRuntime: 'Node 22', removedExports: [], addedExports: [], changedArity: [], changedKind: [],
  functionsCompared: 3, functionsSkipped: [], propertiesChecked: 336, propertiesMatched: 336, mismatchCount: 0, mismatches: [],
  brokenInBaseline: 0, brokenExamples: [], seed: 42, ...over,
});

const input = (over: Partial<ReportInput> = {}): ReportInput => ({
  repoUrl: 'https://github.com/octocat/old-lib',
  packageName: 'old-lib',
  daysSinceLastCommit: 3000,
  lastCommitDate: '2018-03-01T00:00:00Z',
  latestNpmRelease: '2018-03-02T00:00:00Z',
  before: meas(),
  after: meas({ tests: { passed: 5, failed: 0, total: 5, parsed: true, framework: 'mocha', exitCode: 0, timedOut: false, outputTail: '' }, audit: { critical: 0, high: 0, moderate: 0, low: 0 }, outdated: 0, nodeCompatible: true }, 88),
  steps: [{ name: 'update dependencies within their ranges', kept: true, note: 'score 50 -> 70' }],
  iterations: 1,
  stoppedBecause: 'tests-pass',
  corrections: [],
  verification: verification(),
  changedFiles: ['index.js', 'package-lock.json'],
  engineName: 'kiro-cli (container)',
  generatedAt: '2026-11-28T10:00:00.000Z',
  ...over,
});

describe('buildReport', () => {
  it('has every section and shows measured numbers', () => {
    const md = buildReport(input());
    for (const h of ['# Resurrection Report: old-lib', '## Vitality', '## What changed', '## Verification', '## Remaining problems', '## What this does not prove']) {
      expect(md).toContain(h);
    }
    expect(md).toContain('| Vitality score (0 to 100) | 50 | 88 |');
    expect(md).toContain('| Tests | 3 of 5 pass | 5 of 5 pass |');
    expect(md).toContain('Seed: 42');
    expect(md).toContain('None found by the checks above.');
    expect(md).toContain('**Verification: Verified: no behavior change found.**');
  });

  it('separates the header lines and uses correct plurals', () => {
    const md = buildReport(input({ after: meas({ outdated: 1 }) }));
    expect(md).toContain('Repository: https://github.com/octocat/old-lib\n\nLast commit:');
    expect(md).toContain('1 dependency is still outdated.');
    expect(buildReport(input({ after: meas({ outdated: 2 }) }))).toContain('2 dependencies are still outdated.');
  });

  it('lists differences with their evidence and reports remaining problems when unsafe', () => {
    const md = buildReport(
      input({
        verification: verification({
          status: 'unsafe', safe: false, reasons: ['1 of 336 checked calls gave a different result from the original.'],
          mismatchCount: 1, mismatches: [{ name: 'sum', input: '[-5, 5]', before: '0', after: '5' }],
        }),
        corrections: [{ n: 1, kept: false, note: 'it did not reduce the differences (1 remain)', problemsBefore: 1, problemsAfter: 1 }],
      }),
    );
    expect(md).toContain('Unsafe: behavior changed');
    expect(md).toContain('| `sum` | `[-5, 5]` | `0` | `5` |');
    expect(md).toContain('round 1: rolled back');
    expect(md).toContain('- 1 of 336 checked calls gave a different result from the original.');
  });

  it('says when the audit is unavailable and when tests or installs still fail', () => {
    const md = buildReport(input({ after: meas({ audit: null, installOk: false }, 20) }));
    expect(md).toContain('| Vulnerabilities | 1 critical, 2 high, 0 moderate, 0 low | unavailable |');
    expect(md).toContain('dependencies do not install');
    expect(md).toContain('Dependencies still do not install.');
  });

  it('keeps untrusted text on one line and out of the table structure (property)', () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), fc.string(), (name, before, after) => {
        const md = buildReport(
          input({
            packageName: name,
            changedFiles: [name],
            verification: verification({
              status: 'unsafe', safe: false, mismatchCount: 1, reasons: [before],
              mismatches: [{ name, input: name, before, after }],
            }),
          }),
        );
        for (const line of md.split('\n')) {
          if (line.startsWith('| ') && !line.startsWith('| ---')) {
            // Unescaped pipes would add columns. Header rows have 3 or 4 cells, so check the evidence row.
            const cells = line.split(/(?<!\\)\|/).length - 2;
            expect([3, 4]).toContain(cells);
          }
        }
        expect(md).not.toMatch(/`[^`\n]*\n[^`\n]*`.*\|/);
      }),
    );
  });
});

describe('cell', () => {
  it('flattens lines, neutralizes backticks and pipes, and truncates', () => {
    expect(cell('a\nb`c|d')).toBe("a b'c\\|d");
    expect(cell('x'.repeat(200), 10)).toBe('xxxxxxxxxx...');
  });
});
