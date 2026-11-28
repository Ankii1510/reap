import type { VerificationResult } from '@necromancer/shared';
import type { Measurement } from '../autopsy/measure';
import type { RitualStep } from '../ritual/ritual';
import type { CorrectionRound } from '../verification/correct';

export interface ReportInput {
  repoUrl: string;
  packageName: string;
  daysSinceLastCommit: number;
  lastCommitDate: string | null;
  latestNpmRelease: string | null;
  before: Measurement;
  after: Measurement;
  steps: RitualStep[];
  iterations: number;
  stoppedBecause: string;
  corrections: CorrectionRound[];
  verification: VerificationResult;
  changedFiles: string[];
  engineName: string;
  generatedAt: string;
}

/** One line of untrusted text, safe inside a markdown table cell or code span. */
export function cell(s: string, max = 120): string {
  const t = s.replace(/[\r\n]+/g, ' ').replace(/`/g, "'").replace(/\|/g, '\\|');
  return t.length > max ? `${t.slice(0, max)}...` : t;
}
const code = (s: string, max?: number): string => `\`${cell(s, max)}\``;

const vulnText = (m: Measurement): string => {
  const a = m.audit;
  return a ? `${a.critical} critical, ${a.high} high, ${a.moderate} moderate, ${a.low} low` : 'unavailable';
};
const vulnTotal = (m: Measurement): number => (m.audit ? m.audit.critical + m.audit.high + m.audit.moderate + m.audit.low : 0);
const testsText = (m: Measurement): string =>
  m.installOk ? `${m.tests.passed} of ${m.tests.total} pass` : 'dependencies do not install';
const outdatedText = (m: Measurement): string => `${m.outdated ?? 'unknown'} of ${m.totalDeps}`;

const STATUS_TITLE: Record<VerificationResult['status'], string> = {
  verified: 'Verified: no behavior change found',
  unsafe: 'Unsafe: behavior changed',
  inconclusive: 'Inconclusive: could not be checked',
};

function remainingProblems(i: ReportInput): string[] {
  const out: string[] = [];
  const a = i.after;
  if (!a.installOk) out.push('Dependencies still do not install.');
  else if (a.tests.failed > 0) out.push(`${a.tests.failed} of ${a.tests.total} tests still fail.`);
  if (a.audit && vulnTotal(a) > 0) out.push(`Known vulnerabilities remain: ${vulnText(a)}.`);
  if (a.outdated !== null && a.outdated > 0) out.push(`${a.outdated} ${a.outdated === 1 ? 'dependency is' : 'dependencies are'} still outdated.`);
  if (i.verification.status !== 'verified') for (const r of i.verification.reasons) out.push(cell(r, 300));
  return out;
}

/** Builds the Resurrection Report. Every number comes from a measurement, never from model text. */
export function buildReport(i: ReportInput): string {
  const v = i.verification;
  const b = i.before;
  const a = i.after;
  const L: string[] = [];

  L.push(`# Resurrection Report: ${cell(i.packageName || 'unnamed package', 80)}`, '');
  L.push(`Repository: ${i.repoUrl}`, '');
  L.push(`Last commit: ${i.lastCommitDate ?? 'unknown'} (${i.daysSinceLastCommit} days ago). Latest npm release: ${i.latestNpmRelease ?? 'not found'}.`, '');
  L.push(`Generated: ${i.generatedAt} with ${cell(i.engineName, 60)}.`, '');

  L.push(`**Verification: ${STATUS_TITLE[v.status]}.**`, '');

  L.push('## Vitality', '');
  L.push('| Measure | Before | After |', '| --- | --- | --- |');
  L.push(`| Vitality score (0 to 100) | ${b.score.total} | ${a.score.total} |`);
  L.push(`| Tests | ${testsText(b)} | ${testsText(a)} |`);
  L.push(`| Vulnerabilities | ${vulnText(b)} | ${vulnText(a)} |`);
  L.push(`| Outdated dependencies | ${outdatedText(b)} | ${outdatedText(a)} |`);
  L.push(`| Tests run on Node 24 | ${b.nodeCompatible ? 'yes' : 'no'} | ${a.nodeCompatible ? 'yes' : 'no'} |`, '');
  if (a.score.freshness < 10) {
    L.push(`The freshness part of the score (${a.score.freshness} of 10) depends on the date of the last commit, so a revival cannot raise it.`, '');
  }

  L.push('## What changed', '');
  if (i.changedFiles.length === 0) {
    L.push('No files changed.', '');
  } else {
    const shown = i.changedFiles.slice(0, 30).map((f) => `- ${code(f, 160)}`);
    L.push(...shown);
    if (i.changedFiles.length > 30) L.push(`- ...and ${i.changedFiles.length - 30} more`);
    L.push('');
  }
  L.push(`Repair attempts by the model: ${i.iterations}. The ritual stopped because: ${cell(i.stoppedBecause, 40)}.`, '');
  if (i.steps.length > 0) {
    L.push('Steps:', '');
    for (const s of i.steps) L.push(`- ${s.kept ? 'kept' : 'discarded'}: ${cell(s.name, 100)} (${cell(s.note, 160)})`);
    L.push('');
  }
  if (i.corrections.length > 0) {
    L.push('Corrections after verification:', '');
    for (const c of i.corrections) {
      L.push(`- round ${c.n}: ${c.kept ? 'kept' : 'rolled back'}. ${cell(c.note, 200)}`);
    }
    L.push('');
  }

  L.push('## Verification', '');
  for (const r of v.reasons) L.push(`- ${cell(r, 300)}`);
  L.push('');
  L.push(`- Original code ran on: ${v.baseline}. Revived code ran on: ${v.revivedRuntime}.`);
  L.push(`- Functions compared: ${v.functionsCompared}. Calls checked: ${v.propertiesChecked}. Calls with the same result: ${v.propertiesMatched}.`);
  L.push(`- Seed: ${v.seed}. The same seed generates the same inputs.`);
  if (v.brokenInBaseline > 0) {
    L.push(`- Calls that fail in the original with removed Node APIs, so there was nothing to compare: ${v.brokenInBaseline}.`);
  }
  if (v.removedExports.length > 0) L.push(`- Removed exports: ${v.removedExports.map((n) => code(n)).join(', ')}.`);
  if (v.addedExports.length > 0) L.push(`- Added exports: ${v.addedExports.map((n) => code(n)).join(', ')}.`);
  for (const c of v.changedArity) L.push(`- Arity changed for ${code(c.name)}: ${c.before} to ${c.after}.`);
  for (const c of v.changedKind) L.push(`- Export type changed for ${code(c.name)}: ${cell(c.before, 20)} to ${cell(c.after, 20)}.`);
  L.push('');

  if (v.mismatches.length > 0) {
    L.push(`Differences found (${v.mismatchCount} in total, first ${v.mismatches.length} shown):`, '');
    L.push('| Function | Input | Original | Revived |', '| --- | --- | --- | --- |');
    for (const m of v.mismatches) {
      L.push(`| ${code(m.name, 60)} | ${code(m.input)} | ${code(m.before)} | ${code(m.after)} |`);
    }
    L.push('');
  }
  if (v.functionsSkipped.length > 0) {
    L.push('Skipped:', '');
    for (const s of v.functionsSkipped.slice(0, 20)) L.push(`- ${code(s.name, 60)}: ${cell(s.reason, 100)}`);
    if (v.functionsSkipped.length > 20) L.push(`- ...and ${v.functionsSkipped.length - 20} more`);
    L.push('');
  }

  L.push('## Remaining problems', '');
  const problems = remainingProblems(i);
  if (problems.length === 0) L.push('None found by the checks above.', '');
  else L.push(...problems.map((p) => `- ${p}`), '');

  L.push('## What this does not prove', '');
  L.push(
    'Verification calls exported functions with up to 3 arguments and compares results for generated inputs (primitives, special numbers, arrays and plain objects). Classes, functions with more arguments, callbacks, streams and stateful behavior are not exercised. A passing check is evidence, not a proof. Read the patch before you use it.',
    '',
  );
  return L.join('\n');
}
