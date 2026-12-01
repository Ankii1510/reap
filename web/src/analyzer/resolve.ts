/** Resolves import specifiers to files of the repository. All paths are POSIX style and relative to the repository root. */

export const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts'] as const;

const JS_TO_TS: Record<string, string[]> = {
  '.js': ['.ts', '.tsx'],
  '.jsx': ['.tsx'],
  '.mjs': ['.mts'],
  '.cjs': ['.cts'],
};

export function dirname(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i);
}

export function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** Joins and normalizes. Returns null when the result would leave the repository root. */
export function joinPath(base: string, rel: string): string | null {
  const out: string[] = base === '' ? [] : base.split('/');
  for (const part of rel.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (out.length === 0) return null;
      out.pop();
    } else {
      out.push(part);
    }
  }
  return out.join('/');
}

export interface AliasRule {
  /** Text before the `*` of a tsconfig `paths` key. */
  prefix: string;
  /** Text after the `*`, or null when the key has no `*`. */
  suffix: string | null;
  /** Target patterns, relative to the repository root. */
  targets: string[];
}

export interface ResolveContext {
  files: ReadonlySet<string>;
  aliases?: readonly AliasRule[];
  /** Directory that bare specifiers are tried against, from tsconfig `baseUrl`. */
  baseUrl?: string | null;
}

function tryFile(base: string, files: ReadonlySet<string>): string | null {
  if (files.has(base)) return base;
  for (const ext of SOURCE_EXTENSIONS) if (files.has(base + ext)) return base + ext;
  const dot = base.lastIndexOf('.');
  const ext = dot < 0 ? '' : base.slice(dot);
  const swaps = JS_TO_TS[ext];
  if (swaps) for (const s of swaps) if (files.has(base.slice(0, dot) + s)) return base.slice(0, dot) + s;
  for (const e of SOURCE_EXTENSIONS) if (files.has(`${base}/index${e}`)) return `${base}/index${e}`;
  return null;
}

/** The repository file that `specifier` (written in `from`) refers to, or null for packages, built-ins and anything not found. */
export function resolveImport(from: string, specifier: string, ctx: ResolveContext): string | null {
  if (specifier.startsWith('.')) {
    const joined = joinPath(dirname(from), specifier);
    return joined === null ? null : tryFile(joined, ctx.files);
  }
  for (const rule of ctx.aliases ?? []) {
    let matched: string | null = null;
    if (rule.suffix === null) {
      if (specifier === rule.prefix) matched = '';
    } else if (specifier.startsWith(rule.prefix) && specifier.endsWith(rule.suffix) && specifier.length >= rule.prefix.length + rule.suffix.length) {
      matched = specifier.slice(rule.prefix.length, specifier.length - rule.suffix.length);
    }
    if (matched === null) continue;
    for (const target of rule.targets) {
      const path = joinPath('', target.includes('*') ? target.replace('*', matched) : target);
      const hit = path === null ? null : tryFile(path, ctx.files);
      if (hit) return hit;
    }
  }
  if (ctx.baseUrl !== undefined && ctx.baseUrl !== null) {
    const path = joinPath(ctx.baseUrl, specifier);
    const hit = path === null ? null : tryFile(path, ctx.files);
    if (hit) return hit;
  }
  return null;
}

/** Removes comments and trailing commas so that a tsconfig.json (which allows both) can go through JSON.parse. */
export function stripJsonComments(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i] as string;
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      const close = text.indexOf('*/', i + 2);
      i = close < 0 ? text.length : close + 2;
    } else {
      out += c;
      i++;
    }
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

/** Reads `compilerOptions.paths` and `baseUrl` from a tsconfig. Returns empty settings when it cannot be read. */
export function parseTsconfig(text: string | undefined, dir = ''): { aliases: AliasRule[]; baseUrl: string | null } {
  const none = { aliases: [], baseUrl: null };
  if (!text) return none;
  let json: unknown;
  try {
    json = JSON.parse(stripJsonComments(text));
  } catch {
    return none;
  }
  const options = (json as { compilerOptions?: { baseUrl?: unknown; paths?: unknown } } | null)?.compilerOptions;
  if (!options || typeof options !== 'object') return none;
  const baseUrl = typeof options.baseUrl === 'string' ? joinPath(dir, options.baseUrl) : null;
  const aliases: AliasRule[] = [];
  if (options.paths && typeof options.paths === 'object') {
    for (const [key, value] of Object.entries(options.paths as Record<string, unknown>)) {
      if (!Array.isArray(value)) continue;
      const targets = value.filter((v): v is string => typeof v === 'string').map((v) => joinPath(baseUrl ?? dir, v) ?? '');
      const star = key.indexOf('*');
      aliases.push(star < 0 ? { prefix: key, suffix: null, targets } : { prefix: key.slice(0, star), suffix: key.slice(star + 1), targets });
    }
  }
  return { aliases, baseUrl };
}
