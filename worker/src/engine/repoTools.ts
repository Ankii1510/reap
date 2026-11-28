import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { checkPatch } from '../patchGuard';

const HIDDEN = new Set(['.git', 'node_modules']);
const MAX_READ_BYTES = 1024 * 1024;
const MAX_WRITE_BYTES = 200 * 1024;
const MAX_OUTPUT_CHARS = 20_000;
const DEFAULT_LINES = 400;
const MAX_LIST = 200;
const MAX_GREP_MATCHES = 60;
const MAX_GREP_FILES = 2000;
const MAX_GREP_BYTES = 20 * 1024 * 1024;

/**
 * Resolves a model-supplied relative path against `root`. Returns null for anything that is not a plain
 * relative path inside the repo, or that touches `.git` or `node_modules`. Symlinks are checked separately.
 */
export function resolveInside(root: string, rel: unknown): string | null {
  if (typeof rel !== 'string' || rel.length === 0 || rel.length > 500 || rel.includes('\0')) return null;
  if (isAbsolute(rel)) return null;
  const full = resolve(root, rel);
  const r = relative(root, full);
  if (r === '') return full;
  if (r === '..' || r.startsWith(`..${sep}`) || isAbsolute(r)) return null;
  if (r.split(sep).some((seg) => HIDDEN.has(seg))) return null;
  return full;
}

/** True when the deepest existing part of `full` really lives inside `rootReal` after resolving symlinks. */
function realInside(rootReal: string, full: string): boolean {
  let probe = full;
  for (;;) {
    try {
      const real = realpathSync(probe);
      return real === rootReal || real.startsWith(rootReal + sep);
    } catch {
      const parent = dirname(probe);
      if (parent === probe) return false;
      probe = parent;
    }
  }
}

const isSymlink = (p: string): boolean => {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
};

const clip = (s: string): string => (s.length > MAX_OUTPUT_CHARS ? `${s.slice(0, MAX_OUTPUT_CHARS)}\n[output cut]` : s);
const looksBinary = (b: Buffer): boolean => b.subarray(0, 1024).includes(0);

type Args = Record<string, unknown>;
const str = (a: Args, k: string): string | null => (typeof a[k] === 'string' ? (a[k] as string) : null);
const int = (a: Args, k: string): number | null => (Number.isInteger(a[k]) ? (a[k] as number) : null);

export const TOOL_NAMES = ['list_files', 'read_file', 'grep', 'write_file', 'replace_in_file'] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

/**
 * File tools for a model, confined to one repo directory. They never run code and they return error
 * text instead of throwing, so the model can read the message and try something else.
 */
export class RepoTools {
  private readonly root: string;
  private readonly rootReal: string;

  constructor(root: string) {
    this.root = resolve(root);
    this.rootReal = realpathSync(this.root);
  }

  run(name: string, args: Args): string {
    try {
      switch (name) {
        case 'list_files': return this.list(args);
        case 'read_file': return this.read(args);
        case 'grep': return this.grep(args);
        case 'write_file': return this.write(args);
        case 'replace_in_file': return this.replace(args);
        default: return `error: unknown tool "${name.slice(0, 40)}"`;
      }
    } catch (err) {
      return `error: ${err instanceof Error ? err.message.slice(0, 200) : 'tool failed'}`;
    }
  }

  private path(a: Args, key: string, fallback?: string): { full: string; rel: string } | string {
    const rel = str(a, key) ?? fallback ?? null;
    if (rel === null) return `error: "${key}" is required`;
    const full = resolveInside(this.root, rel);
    if (full === null) return 'error: path must be a relative path inside the repository (not .git or node_modules)';
    if (!realInside(this.rootReal, full)) return 'error: path leaves the repository';
    return { full, rel: relative(this.root, full) || '.' };
  }

  private list(a: Args): string {
    const p = this.path(a, 'path', '.');
    if (typeof p === 'string') return p;
    const entries = readdirSync(p.full, { withFileTypes: true })
      .filter((e) => !HIDDEN.has(e.name))
      .sort((x, y) => (x.name < y.name ? -1 : 1));
    const lines = entries.slice(0, MAX_LIST).map((e) => {
      if (e.isDirectory()) return `${e.name}/`;
      try {
        return `${e.name} (${statSync(join(p.full, e.name)).size} bytes)`;
      } catch {
        return e.name;
      }
    });
    if (entries.length > MAX_LIST) lines.push(`...and ${entries.length - MAX_LIST} more`);
    return clip(lines.join('\n') || '(empty)');
  }

  private read(a: Args): string {
    const p = this.path(a, 'path');
    if (typeof p === 'string') return p;
    const st = statSync(p.full);
    if (!st.isFile()) return 'error: not a regular file';
    if (st.size > MAX_READ_BYTES) return `error: file is too large (${st.size} bytes)`;
    const buf = readFileSync(p.full);
    if (looksBinary(buf)) return 'error: binary file';
    const lines = buf.toString('utf8').split('\n');
    const start = Math.max(1, int(a, 'start_line') ?? 1);
    const end = Math.min(lines.length, int(a, 'end_line') ?? start + DEFAULT_LINES - 1);
    if (start > lines.length) return `error: file has only ${lines.length} lines`;
    const body = lines.slice(start - 1, end).map((l, i) => `${start + i}: ${l}`).join('\n');
    return clip(`[${p.rel}, lines ${start}-${end} of ${lines.length}]\n${body}`);
  }

  private grep(a: Args): string {
    const needle = str(a, 'text');
    if (!needle) return 'error: "text" is required';
    if (needle.length > 200) return 'error: "text" is too long';
    const p = this.path(a, 'path', '.');
    if (typeof p === 'string') return p;
    const hits: string[] = [];
    let files = 0;
    let bytes = 0;
    const walk = (dir: string): void => {
      if (hits.length >= MAX_GREP_MATCHES || files >= MAX_GREP_FILES || bytes >= MAX_GREP_BYTES) return;
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (HIDDEN.has(e.name) || e.isSymbolicLink()) continue;
        const full = join(dir, e.name);
        if (e.isDirectory()) {
          walk(full);
        } else if (e.isFile()) {
          files++;
          const st = statSync(full);
          if (st.size > 300 * 1024) continue;
          bytes += st.size;
          const buf = readFileSync(full);
          if (looksBinary(buf)) continue;
          const rel = relative(this.root, full);
          buf.toString('utf8').split('\n').forEach((line, i) => {
            if (hits.length < MAX_GREP_MATCHES && line.includes(needle)) hits.push(`${rel}:${i + 1}: ${line.trim().slice(0, 200)}`);
          });
        }
        if (hits.length >= MAX_GREP_MATCHES || files >= MAX_GREP_FILES || bytes >= MAX_GREP_BYTES) return;
      }
    };
    const st = statSync(p.full);
    if (st.isDirectory()) walk(p.full);
    else if (st.isFile()) walk(dirname(p.full));
    return hits.length > 0 ? clip(hits.join('\n')) : 'no matches';
  }

  private checkWritable(a: Args): { full: string; rel: string } | string {
    const p = this.path(a, 'path');
    if (typeof p === 'string') return p;
    const guard = checkPatch([p.rel]);
    if (!guard.ok) return `error: not allowed (${guard.rejected[0]?.reason ?? 'rejected'})`;
    if (/(^|\/)package-lock\.json$/.test(p.rel)) return 'error: do not edit lockfiles';
    if (isSymlink(p.full)) return 'error: refusing to write through a symlink';
    return p;
  }

  private write(a: Args): string {
    const p = this.checkWritable(a);
    if (typeof p === 'string') return p;
    const content = str(a, 'content');
    if (content === null) return 'error: "content" is required';
    if (Buffer.byteLength(content) > MAX_WRITE_BYTES) return 'error: content is too large';
    try {
      if (!statSync(p.full).isFile()) return 'error: not a regular file';
    } catch {
      // New file. Its directory must exist inside the repo, which the realpath check already covered.
      mkdirSync(dirname(p.full), { recursive: true });
      if (!realInside(this.rootReal, p.full)) return 'error: path leaves the repository';
    }
    writeFileSync(p.full, content);
    return `ok: wrote ${p.rel} (${Buffer.byteLength(content)} bytes)`;
  }

  private replace(a: Args): string {
    const p = this.checkWritable(a);
    if (typeof p === 'string') return p;
    const oldText = str(a, 'old');
    const newText = str(a, 'new');
    if (!oldText) return 'error: "old" must be a non-empty string';
    if (newText === null) return 'error: "new" is required';
    const st = statSync(p.full);
    if (!st.isFile()) return 'error: not a regular file';
    if (st.size > MAX_READ_BYTES) return 'error: file is too large';
    const text = readFileSync(p.full, 'utf8');
    const count = text.split(oldText).length - 1;
    if (count === 0) return 'error: "old" was not found. Read the file again and copy the text exactly';
    if (count > 1) return `error: "old" appears ${count} times. Include more surrounding text so it matches once`;
    const next = text.replace(oldText, () => newText);
    if (Buffer.byteLength(next) > MAX_WRITE_BYTES) return 'error: result is too large';
    writeFileSync(p.full, next);
    return `ok: replaced 1 occurrence in ${p.rel}`;
  }
}

/** Tool definitions in the OpenAI function-calling format. */
export const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'List the files and folders in a directory of the repository.',
      parameters: { type: 'object', properties: { path: { type: 'string', description: 'Relative directory, default "."' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read a text file with line numbers. Returns up to 400 lines; use start_line and end_line for more.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' }, start_line: { type: 'integer' }, end_line: { type: 'integer' } },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'grep',
      description: 'Find lines that contain a literal piece of text. Not a regular expression.',
      parameters: {
        type: 'object',
        properties: { text: { type: 'string' }, path: { type: 'string', description: 'Relative file or directory, default "."' } },
        required: ['text'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'replace_in_file',
      description: 'Replace one exact piece of text in a file. "old" must appear exactly once. Prefer this over write_file.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' }, old: { type: 'string' }, new: { type: 'string' } },
        required: ['path', 'old', 'new'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Create a file or replace its whole content. Use only for new files or full rewrites.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' }, content: { type: 'string' } },
        required: ['path', 'content'],
      },
    },
  },
] as const;
