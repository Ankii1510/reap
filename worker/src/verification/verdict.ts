export interface VerdictInput {
  baselineLoaded: boolean;
  revivedLoaded: boolean;
  removed: string[];
  changedKind: { name: string; before: string; after: string }[];
  mismatchCount: number;
  propertiesChecked: number;
  propertiesMatched: number;
  brokenCount: number;
  baselineLabel: string;
  /** Runtime the revived code ran on. */
  revivedLabel: string;
}

export interface Verdict {
  status: 'verified' | 'unsafe' | 'inconclusive';
  reasons: string[];
}

/**
 * Turns measurements into the final label. "verified" needs evidence, so having nothing to
 * compare is "inconclusive" and never "verified".
 */
export function decideVerdict(i: VerdictInput): Verdict {
  if (!i.baselineLoaded) {
    return {
      status: 'inconclusive',
      reasons: ['The original code does not load on any Node version we tried, so there is no baseline to compare with.'],
    };
  }
  if (!i.revivedLoaded) {
    return { status: 'unsafe', reasons: ['The revived package fails to load, but the original loads.'] };
  }

  const unsafe: string[] = [];
  if (i.removed.length > 0) unsafe.push(`Removed exports: ${i.removed.join(', ')}.`);
  if (i.changedKind.length > 0) {
    unsafe.push(`Exports changed type: ${i.changedKind.map((c) => `${c.name} (${c.before} to ${c.after})`).join(', ')}.`);
  }
  if (i.mismatchCount > 0) {
    unsafe.push(`${i.mismatchCount} of ${i.propertiesChecked} checked calls gave a different result from the original.`);
    if (i.baselineLabel !== i.revivedLabel) {
      unsafe.push(
        `The two versions ran on different Node versions (${i.baselineLabel} and ${i.revivedLabel}), so some differences may come from changed built-in error messages.`,
      );
    }
  }
  if (unsafe.length > 0) return { status: 'unsafe', reasons: unsafe };

  if (i.propertiesChecked === 0) {
    return {
      status: 'inconclusive',
      reasons: [
        i.brokenCount > 0
          ? 'Every comparable call fails in the original (removed runtime APIs), so nothing could be checked against a baseline.'
          : 'No exported function could be compared. Only the export list was checked.',
      ],
    };
  }

  const where =
    i.baselineLabel === i.revivedLabel
      ? `both run on ${i.baselineLabel}`
      : `original on ${i.baselineLabel}, revived on ${i.revivedLabel}`;
  const reasons = [`All ${i.propertiesMatched} checked calls gave the same result as the original (${where}). No export was removed.`];
  if (i.brokenCount > 0) {
    reasons.push(
      `${i.brokenCount} more calls could not be checked because the original throws "is not a function" style errors on every Node version we tried.`,
    );
  }
  return { status: 'verified', reasons };
}
