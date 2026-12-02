export type Ecosystem = 'npm' | 'PyPI' | 'crates.io' | 'Go' | 'RubyGems' | 'Packagist' | 'Maven';

export interface Dependency {
  ecosystem: Ecosystem;
  name: string;
  version: string;
  /** True when the version is exact (a lockfile, or a pinned `==`), false when it was guessed from a range. */
  locked: boolean;
  /** The file that the dependency was read from, when it is not package.json. */
  source?: string;
}

const NAME = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

export function isPackageName(name: string): boolean {
  return name.length <= 214 && NAME.test(name);
}

/** The lowest version that a semver range allows, such as `^1.2.3` giving `1.2.3`. Returns null for tags, URLs and anything else that is not a plain range. */
export function minVersion(range: string): string | null {
  const m = /^\s*(?:[\^~]|>=|=)?\s*v?(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?(-[0-9A-Za-z.-]+)?(?:\s|$)/.exec(range);
  if (!m) return null;
  const num = (s: string | undefined): string => (s === undefined || s === 'x' || s === '*' ? '0' : s);
  return `${m[1]}.${num(m[2])}.${num(m[3])}${m[4] ?? ''}`;
}

function lockedVersions(lockText: string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (!lockText) return out;
  let lock: { packages?: Record<string, { version?: string }>; dependencies?: Record<string, { version?: string }> };
  try {
    lock = JSON.parse(lockText) as typeof lock;
  } catch {
    return out;
  }
  for (const [key, entry] of Object.entries(lock.packages ?? {})) {
    if (key.startsWith('node_modules/') && !key.slice('node_modules/'.length).includes('node_modules/') && typeof entry?.version === 'string') {
      out.set(key.slice('node_modules/'.length), entry.version);
    }
  }
  if (out.size === 0) for (const [name, entry] of Object.entries(lock.dependencies ?? {})) if (typeof entry?.version === 'string') out.set(name, entry.version);
  return out;
}

/** The packages a project declares, with an exact version for each when one can be found. Packages without a usable version are left out. */
export function readDependencies(pkgText: string | undefined, lockText?: string): Dependency[] {
  if (!pkgText) return [];
  let pkg: Record<string, unknown>;
  try {
    pkg = JSON.parse(pkgText) as Record<string, unknown>;
  } catch {
    return [];
  }
  const locked = lockedVersions(lockText);
  const out = new Map<string, Dependency>();
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    const block = pkg[field];
    if (!block || typeof block !== 'object') continue;
    for (const [name, range] of Object.entries(block as Record<string, unknown>)) {
      if (!isPackageName(name) || typeof range !== 'string' || out.has(name)) continue;
      const exact = locked.get(name);
      if (exact) {
        out.set(name, { ecosystem: 'npm', name, version: exact, locked: true });
        continue;
      }
      const guess = minVersion(range);
      if (guess) out.set(name, { ecosystem: 'npm', name, version: guess, locked: false });
    }
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}
