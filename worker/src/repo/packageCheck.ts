export interface PackageInfo {
  name: string;
  version: string | null;
  testScript: string;
  dependencyCount: number;
  devDependencyCount: number;
  hasLockfile: boolean;
}

export type PackageCheck = { ok: true; info: PackageInfo } | { ok: false; error: string };

const NPM_NAME_RE = /^(?:@[a-z0-9~][a-z0-9._~-]*\/)?[a-z0-9~][a-z0-9._~-]*$/;
const PLACEHOLDER_TEST = /no test specified/i;

/** True for names that are safe to pass as an argument to `npm view`. */
export function isSafeNpmName(name: string): boolean {
  return name.length <= 214 && NPM_NAME_RE.test(name);
}

const countKeys = (v: unknown): number =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v as object).length : 0;

/** Checks a parsed package.json against the rules in requirement R1.2. */
export function checkPackageJson(pkg: unknown, hasLockfile: boolean): PackageCheck {
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) {
    return { ok: false, error: 'package.json is not a JSON object.' };
  }
  const p = pkg as Record<string, unknown>;
  const scripts = p.scripts && typeof p.scripts === 'object' ? (p.scripts as Record<string, unknown>) : {};
  const test = scripts.test;
  if (typeof test !== 'string' || test.trim() === '') {
    return { ok: false, error: 'package.json has no "test" script.' };
  }
  if (PLACEHOLDER_TEST.test(test)) {
    return { ok: false, error: 'The "test" script is the npm placeholder, so there are no real tests.' };
  }
  const name = typeof p.name === 'string' ? p.name : '';
  return {
    ok: true,
    info: {
      name,
      version: typeof p.version === 'string' ? p.version : null,
      testScript: test,
      dependencyCount: countKeys(p.dependencies),
      devDependencyCount: countKeys(p.devDependencies),
      hasLockfile,
    },
  };
}
