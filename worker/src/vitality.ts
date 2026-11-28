import type { VitalityInputs, VitalityScore } from '@necromancer/shared';

const MAX = { tests: 40, vulnerabilities: 20, outdated: 15, nodeCompat: 15, freshness: 10 } as const;
const FRESH_DAYS = 180;
const DEAD_DAYS = 1095;

const clamp = (n: number, lo: number, hi: number): number =>
  Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo;

const nonNeg = (n: number): number => (Number.isFinite(n) && n > 0 ? n : 0);

/** Computes the 0 to 100 vitality score from measured inputs. Pure and total. */
export function computeVitality(input: VitalityInputs): VitalityScore {
  const total = nonNeg(input.testsTotal);
  const passed = Math.min(nonNeg(input.testsPassed), total);
  const tests = total === 0 ? 0 : MAX.tests * (passed / total);

  const v = input.vulnerabilities;
  const penalty =
    8 * nonNeg(v.critical) + 4 * nonNeg(v.high) + 2 * nonNeg(v.moderate) + nonNeg(v.low);
  const vulnerabilities = clamp(MAX.vulnerabilities - penalty, 0, MAX.vulnerabilities);

  const deps = nonNeg(input.totalDeps);
  const outdatedCount = Math.min(nonNeg(input.outdatedDeps), deps);
  const outdated = deps === 0 ? MAX.outdated : MAX.outdated * (1 - outdatedCount / deps);

  const nodeCompat = input.nodeCompatible ? MAX.nodeCompat : 0;

  const days = nonNeg(input.daysSinceLastCommit);
  const freshness =
    days <= FRESH_DAYS
      ? MAX.freshness
      : days >= DEAD_DAYS
        ? 0
        : (MAX.freshness * (DEAD_DAYS - days)) / (DEAD_DAYS - FRESH_DAYS);

  const sum = tests + vulnerabilities + outdated + nodeCompat + freshness;
  const round1 = (n: number): number => Math.round(n * 10) / 10;

  return {
    total: clamp(Math.round(sum), 0, 100),
    tests: round1(tests),
    vulnerabilities: round1(vulnerabilities),
    outdated: round1(outdated),
    nodeCompat,
    freshness: round1(freshness),
  };
}
