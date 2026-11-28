export interface PatchCheck {
  ok: boolean;
  rejected: { path: string; reason: string }[];
}

const TEST_DIR = /(^|\/)(test|tests|__tests__|spec|specs|__mocks__|__snapshots__|fixtures)\//i;
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/i;

function normalize(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '');
}

export function isTestPath(path: string): boolean {
  const p = normalize(path);
  return TEST_DIR.test(p) || TEST_FILE.test(p);
}

/**
 * Decides whether a set of changed files is allowed.
 * The model may not edit tests, leave the repo, or touch git internals.
 */
export function checkPatch(changedFiles: string[]): PatchCheck {
  const rejected: PatchCheck['rejected'] = [];
  for (const raw of changedFiles) {
    const p = normalize(raw);
    if (p.startsWith('/') || /^[a-zA-Z]:/.test(p) || p.split('/').includes('..')) {
      rejected.push({ path: raw, reason: 'path leaves the repository' });
    } else if (p === '.git' || p.startsWith('.git/')) {
      rejected.push({ path: raw, reason: 'git internals are off limits' });
    } else if (isTestPath(p)) {
      rejected.push({ path: raw, reason: 'test files may not be modified' });
    }
  }
  return { ok: rejected.length === 0, rejected };
}
