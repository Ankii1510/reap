export type Phase =
  | 'queued'
  | 'autopsy'
  | 'ritual'
  | 'verification'
  | 'report'
  | 'done'
  | 'failed';

/** Measured facts about a repo. Every field comes from a command result. */
export interface VitalityInputs {
  testsPassed: number;
  testsTotal: number;
  /** True when install and the test command ran on Node 24. */
  nodeCompatible: boolean;
  vulnerabilities: { critical: number; high: number; moderate: number; low: number };
  outdatedDeps: number;
  totalDeps: number;
  daysSinceLastCommit: number;
}

export interface VitalityScore {
  total: number;
  tests: number;
  vulnerabilities: number;
  outdated: number;
  nodeCompat: number;
  freshness: number;
}

export interface VerificationItem {
  name: string;
  input: string;
  before: string;
  after: string;
}

export interface VerificationResult {
  /** verified: no difference found. unsafe: evidence of a change. inconclusive: not enough to decide. */
  status: 'verified' | 'unsafe' | 'inconclusive';
  /** True only when status is `verified`. */
  safe: boolean;
  reasons: string[];
  /** Runtime used to run the original code, for example "Node 22", or "none". */
  baseline: string;
  /** Runtime used to run the revived code. Equal to `baseline` when both ran on the same Node. */
  revivedRuntime: string;
  removedExports: string[];
  addedExports: string[];
  changedArity: { name: string; before: number; after: number }[];
  changedKind: { name: string; before: string; after: string }[];
  functionsCompared: number;
  functionsSkipped: { name: string; reason: string }[];
  /** Calls where both versions gave a comparable result. */
  propertiesChecked: number;
  propertiesMatched: number;
  mismatchCount: number;
  /** First mismatches, at most 20. */
  mismatches: VerificationItem[];
  /** Calls where the original throws "is not a function" style errors, so no baseline exists. */
  brokenInBaseline: number;
  brokenExamples: VerificationItem[];
  seed: number;
}

export type RitualEvent =
  | { type: 'phase'; phase: Phase }
  | { type: 'log'; level: 'info' | 'warn' | 'error'; message: string }
  | { type: 'score'; when: 'before' | 'after'; value: VitalityScore }
  | { type: 'iteration'; n: number; testsPassed: number; testsFailed: number }
  | { type: 'verification'; result: VerificationResult }
  /** `revived` is true when the install works and every test passes, so the library is usable again. */
  | { type: 'done'; reportMarkdown: string; safe: boolean; revived: boolean }
  | { type: 'error'; message: string };
