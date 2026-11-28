import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { VitalityInputs } from '@necromancer/shared';
import { computeVitality } from './vitality';

const inputs = fc.record({
  testsPassed: fc.integer({ min: 0, max: 5000 }),
  testsTotal: fc.integer({ min: 0, max: 5000 }),
  nodeCompatible: fc.boolean(),
  vulnerabilities: fc.record({
    critical: fc.integer({ min: 0, max: 50 }),
    high: fc.integer({ min: 0, max: 50 }),
    moderate: fc.integer({ min: 0, max: 50 }),
    low: fc.integer({ min: 0, max: 50 }),
  }),
  outdatedDeps: fc.integer({ min: 0, max: 500 }),
  totalDeps: fc.integer({ min: 0, max: 500 }),
  daysSinceLastCommit: fc.integer({ min: 0, max: 5000 }),
}) satisfies fc.Arbitrary<VitalityInputs>;

describe('computeVitality', () => {
  it('is always an integer from 0 to 100', () => {
    fc.assert(
      fc.property(inputs, (i) => {
        const { total } = computeVitality(i);
        expect(Number.isInteger(total)).toBe(true);
        expect(total).toBeGreaterThanOrEqual(0);
        expect(total).toBeLessThanOrEqual(100);
      }),
    );
  });

  it('never decreases when more tests pass', () => {
    fc.assert(
      fc.property(inputs, fc.nat(100), (i, extra) => {
        const base = { ...i, testsPassed: Math.min(i.testsPassed, i.testsTotal) };
        const more = { ...base, testsPassed: Math.min(base.testsPassed + extra, base.testsTotal) };
        expect(computeVitality(more).total).toBeGreaterThanOrEqual(computeVitality(base).total);
      }),
    );
  });

  it('never decreases when vulnerabilities are removed', () => {
    fc.assert(
      fc.property(inputs, (i) => {
        const fixed = { ...i, vulnerabilities: { critical: 0, high: 0, moderate: 0, low: 0 } };
        expect(computeVitality(fixed).total).toBeGreaterThanOrEqual(computeVitality(i).total);
      }),
    );
  });

  it('never decreases when the repo becomes Node-compatible', () => {
    fc.assert(
      fc.property(inputs, (i) => {
        const before = { ...i, nodeCompatible: false };
        const after = { ...i, nodeCompatible: true };
        expect(computeVitality(after).total).toBeGreaterThanOrEqual(computeVitality(before).total);
      }),
    );
  });

  it('gives a fresh, fully healthy repo 100', () => {
    const s = computeVitality({
      testsPassed: 10,
      testsTotal: 10,
      nodeCompatible: true,
      vulnerabilities: { critical: 0, high: 0, moderate: 0, low: 0 },
      outdatedDeps: 0,
      totalDeps: 12,
      daysSinceLastCommit: 5,
    });
    expect(s.total).toBe(100);
  });

  it('gives a repo with no tests zero test points', () => {
    const s = computeVitality({
      testsPassed: 0,
      testsTotal: 0,
      nodeCompatible: true,
      vulnerabilities: { critical: 0, high: 0, moderate: 0, low: 0 },
      outdatedDeps: 0,
      totalDeps: 0,
      daysSinceLastCommit: 0,
    });
    expect(s.tests).toBe(0);
  });

  it('caps an old repo at 90 even when everything else is perfect', () => {
    const s = computeVitality({
      testsPassed: 10,
      testsTotal: 10,
      nodeCompatible: true,
      vulnerabilities: { critical: 0, high: 0, moderate: 0, low: 0 },
      outdatedDeps: 0,
      totalDeps: 12,
      daysSinceLastCommit: 2000,
    });
    expect(s.total).toBe(90);
  });
});
