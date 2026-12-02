import type { Dependency, Ecosystem } from './deps';

/** Names that a package of each ecosystem may have. They end up in a command that people copy, so anything else is dropped. */
export const NAME_PATTERN: Record<Ecosystem, RegExp> = {
  npm: /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/,
  PyPI: /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
  'crates.io': /^[A-Za-z0-9_-]+$/,
  Go: /^[A-Za-z0-9._~/-]+$/,
  RubyGems: /^[A-Za-z0-9_.-]+$/,
  Packagist: /^[a-z0-9_.-]+\/[a-z0-9_.-]+$/,
  Maven: /^[A-Za-z0-9_.-]+:[A-Za-z0-9_.-]+$/,
};

const VERSION = /^[0-9][A-Za-z0-9.+_~!-]*$/;

function make(ecosystem: Ecosystem, name: string, version: string, source: string, locked: boolean): Dependency | null {
  if (name.length > 214 || !NAME_PATTERN[ecosystem].test(name) || !VERSION.test(version)) return null;
  return { ecosystem, name, version, locked, source };
}

/** Python names are compared without case and with `-`, `_` and `.` treated alike (PEP 503). */
const pythonName = (n: string): string => n.toLowerCase().replace(/[-_.]+/g, '-');

function requirements(path: string, text: string): Dependency[] {
  const out: Dependency[] = [];
  for (const raw of text.split('\n')) {
    let line = raw.replace(/(^|\s)#.*$/, '').trim();
    if (line === '' || line.startsWith('-') || line.includes('://') || line.includes(' @ ')) continue;
    line = (line.split(';')[0] as string).replace(/\s+--\S+.*$/, '').trim();
    const m = /^([A-Za-z0-9][A-Za-z0-9._-]*)(\[[^\]]*\])?\s*===?\s*([0-9][A-Za-z0-9.!+_-]*)$/.exec(line);
    const d = m ? make('PyPI', pythonName(m[1] as string), m[3] as string, path, true) : null;
    if (d) out.push(d);
  }
  return out;
}

function poetryLock(path: string, text: string): Dependency[] {
  const out: Dependency[] = [];
  for (const m of text.matchAll(/\[\[package\]\]\s*\nname = "([^"]+)"\s*\nversion = "([^"]+)"/g)) {
    const d = make('PyPI', pythonName(m[1] as string), m[2] as string, path, true);
    if (d) out.push(d);
  }
  return out;
}

function jsonObject(text: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(text) as unknown;
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function pipfileLock(path: string, text: string): Dependency[] {
  const json = jsonObject(text);
  const out: Dependency[] = [];
  if (!json) return out;
  for (const section of ['default', 'develop']) {
    const block = json[section];
    if (!block || typeof block !== 'object') continue;
    for (const [name, info] of Object.entries(block as Record<string, { version?: unknown }>)) {
      const m = typeof info?.version === 'string' ? /^===?\s*(.+)$/.exec(info.version) : null;
      const d = m ? make('PyPI', pythonName(name), m[1] as string, path, true) : null;
      if (d) out.push(d);
    }
  }
  return out;
}

function cargoLock(path: string, text: string): Dependency[] {
  const out: Dependency[] = [];
  for (const m of text.matchAll(/\[\[package\]\]\s*\nname = "([^"]+)"\s*\nversion = "([^"]+)"(?:\s*\nsource = "([^"]+)")?/g)) {
    if (!m[3]?.startsWith('registry+')) continue; // the project's own crates and git or path dependencies are not on crates.io
    const d = make('crates.io', m[1] as string, m[2] as string, path, true);
    if (d) out.push(d);
  }
  return out;
}

function goMod(path: string, text: string): Dependency[] {
  const out: Dependency[] = [];
  let inBlock = false;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\/\/.*$/, '').trim();
    if (line === '') continue;
    let body: string | null = null;
    if (inBlock) {
      if (line === ')') inBlock = false;
      else body = line;
    } else if (/^require\s*\($/.test(line)) inBlock = true;
    else if (line.startsWith('require ')) body = line.slice('require '.length).trim();
    if (body === null) continue;
    const m = /^(\S+)\s+v(\S+)$/.exec(body);
    const d = m ? make('Go', m[1] as string, m[2] as string, path, true) : null;
    if (d) out.push(d);
  }
  return out;
}

function gemfileLock(path: string, text: string): Dependency[] {
  const out: Dependency[] = [];
  let inSpecs = false;
  for (const line of text.split('\n')) {
    if (/^\S/.test(line)) inSpecs = false;
    if (/^ {2}specs:\s*$/.test(line)) {
      inSpecs = true;
      continue;
    }
    if (!inSpecs) continue;
    const m = /^ {4}([A-Za-z0-9_.-]+) \((\d[A-Za-z0-9.]*)(?:-[^)]*)?\)\s*$/.exec(line);
    const d = m ? make('RubyGems', m[1] as string, m[2] as string, path, true) : null;
    if (d) out.push(d);
  }
  return out;
}

function composerLock(path: string, text: string): Dependency[] {
  const json = jsonObject(text);
  const out: Dependency[] = [];
  if (!json) return out;
  for (const section of ['packages', 'packages-dev']) {
    const list = json[section];
    if (!Array.isArray(list)) continue;
    for (const p of list as { name?: unknown; version?: unknown }[]) {
      if (typeof p?.name !== 'string' || typeof p.version !== 'string') continue;
      const d = make('Packagist', p.name, p.version.replace(/^v/, ''), path, true);
      if (d) out.push(d);
    }
  }
  return out;
}

function pomXml(path: string, text: string): Dependency[] {
  const out: Dependency[] = [];
  for (const m of text.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)) {
    const body = m[1] as string;
    const tag = (t: string): string | null => new RegExp(`<${t}>\\s*([^<$]+?)\\s*</${t}>`).exec(body)?.[1] ?? null;
    const group = tag('groupId');
    const artifact = tag('artifactId');
    const version = tag('version'); // a version taken from a property (`${...}`) is left out: it cannot be read here
    const d = group && artifact && version ? make('Maven', `${group}:${artifact}`, version, path, true) : null;
    if (d) out.push(d);
  }
  return out;
}

const BY_NAME: Record<string, (path: string, text: string) => Dependency[]> = {
  'poetry.lock': poetryLock,
  'Pipfile.lock': pipfileLock,
  'Cargo.lock': cargoLock,
  'go.mod': goMod,
  'Gemfile.lock': gemfileLock,
  'composer.lock': composerLock,
  'pom.xml': pomXml,
};

const base = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/** A file that lists dependencies of a project in an ecosystem other than npm. */
export function isManifestPath(path: string): boolean {
  if (/(^|\/)(node_modules|vendor|third_party|\.venv|venv|target|dist|build)\//.test(path)) return false;
  const name = base(path);
  return name in BY_NAME || /^(dev-|test-)?requirements([-_.][A-Za-z0-9_.-]*)?\.txt$/.test(name) || /(^|\/)requirements\/[A-Za-z0-9_.-]+\.txt$/.test(path);
}

/** The pinned dependencies that a manifest or lock file names. Versions that are ranges, and anything that cannot be read, are left out. */
export function parseManifest(path: string, text: string): Dependency[] {
  const name = base(path);
  const parse = BY_NAME[name];
  if (parse) return parse(path, text);
  return isManifestPath(path) ? requirements(path, text) : [];
}

/** Dependencies of every manifest, without duplicates, in a stable order. */
export function readManifests(files: ReadonlyMap<string, string>): Dependency[] {
  const seen = new Map<string, Dependency>();
  for (const path of [...files.keys()].sort()) {
    for (const d of parseManifest(path, files.get(path) as string)) {
      const key = `${d.ecosystem}\0${d.name}\0${d.version}`;
      if (!seen.has(key)) seen.set(key, d);
    }
  }
  return [...seen.values()].sort((a, b) => a.ecosystem.localeCompare(b.ecosystem) || a.name.localeCompare(b.name));
}
