export interface TestCounts {
  passed: number;
  failed: number;
  total: number;
  /** False when counts came from the exit code only, because no known format matched. */
  parsed: boolean;
  framework: string;
}

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\u001b\[[0-9;]*[A-Za-z]/g;
export const stripAnsi = (s: string): string => s.replace(ANSI_RE, '');

const num = (s: string | undefined): number => (s ? Number.parseInt(s, 10) : 0);
const first = (re: RegExp, text: string): number => num(re.exec(text)?.[1]);

/**
 * Reads pass and fail counts from the output of common JavaScript test runners.
 * Falls back to the exit code (one pseudo-test) when nothing matches.
 */
export function parseTestOutput(raw: string, exitCode: number | null): TestCounts {
  const text = stripAnsi(raw);

  const jest = /^\s*Tests:\s+(.*)$/m.exec(text);
  if (jest?.[1] && /\d+ total/.test(jest[1])) {
    const line = jest[1];
    const failed = first(/(\d+) failed/, line);
    const total = first(/(\d+) total/, line);
    const passed = first(/(\d+) passed/, line);
    return { passed, failed, total, parsed: true, framework: 'jest' };
  }

  const vitest = /^\s*Tests\s+(.*?)\((\d+)\)\s*$/m.exec(text);
  if (vitest?.[1] !== undefined) {
    const failed = first(/(\d+) failed/, vitest[1]);
    const passed = first(/(\d+) passed/, vitest[1]);
    return { passed, failed, total: num(vitest[2]), parsed: true, framework: 'vitest' };
  }

  const nodeTest = /^ℹ tests (\d+)\s*$/m.exec(text);
  if (nodeTest) {
    return {
      passed: first(/^ℹ pass (\d+)/m, text),
      failed: first(/^ℹ fail (\d+)/m, text),
      total: num(nodeTest[1]),
      parsed: true,
      framework: 'node:test',
    };
  }

  const mochaPass = /(\d+) passing/.exec(text);
  const mochaFail = /(\d+) failing/.exec(text);
  if (mochaPass || mochaFail) {
    const passed = num(mochaPass?.[1]);
    const failed = num(mochaFail?.[1]);
    return { passed, failed, total: passed + failed, parsed: true, framework: 'mocha' };
  }

  const tapTests = /^# tests (\d+)\s*$/m.exec(text);
  if (tapTests) {
    return {
      passed: first(/^# pass\s+(\d+)/m, text),
      failed: first(/^# fail\s+(\d+)/m, text),
      total: num(tapTests[1]),
      parsed: true,
      framework: 'tap',
    };
  }

  const avaPass = /(\d+) tests? passed/.exec(text);
  const avaFail = /(\d+) tests? failed/.exec(text);
  if (avaPass || avaFail) {
    const passed = num(avaPass?.[1]);
    const failed = num(avaFail?.[1]);
    return { passed, failed, total: passed + failed, parsed: true, framework: 'ava' };
  }

  return exitCode === 0
    ? { passed: 1, failed: 0, total: 1, parsed: false, framework: 'exit-code' }
    : { passed: 0, failed: 1, total: 1, parsed: false, framework: 'exit-code' };
}

export interface AuditCounts {
  critical: number;
  high: number;
  moderate: number;
  low: number;
}

/** Parses `npm audit --json`. Returns null when the output is not a usable audit report. */
export function parseAudit(stdout: string): AuditCounts | null {
  try {
    const data = JSON.parse(stdout) as { metadata?: { vulnerabilities?: Record<string, number> } };
    const v = data.metadata?.vulnerabilities;
    if (!v) return null;
    const n = (k: string): number => (typeof v[k] === 'number' ? (v[k] as number) : 0);
    return { critical: n('critical'), high: n('high'), moderate: n('moderate'), low: n('low') };
  } catch {
    return null;
  }
}

/** Parses `npm outdated --json` (an object keyed by package name). Empty output means none. */
export function parseOutdated(stdout: string): number | null {
  const text = stdout.trim();
  if (text === '') return 0;
  try {
    const data = JSON.parse(text) as unknown;
    return data && typeof data === 'object' && !Array.isArray(data) ? Object.keys(data).length : null;
  } catch {
    return null;
  }
}

/** Picks the newest publish time from `npm view <pkg> time --json`. */
export function parseLatestRelease(stdout: string): string | null {
  try {
    const data = JSON.parse(stdout) as Record<string, string>;
    let best: string | null = null;
    for (const [key, value] of Object.entries(data)) {
      if (key === 'created' || key === 'modified') continue;
      if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) continue;
      if (best === null || Date.parse(value) > Date.parse(best)) best = value;
    }
    return best;
  } catch {
    return null;
  }
}
