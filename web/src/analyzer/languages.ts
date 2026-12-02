import type { Comment } from './tokenizer';

/**
 * How comments and strings look in each language, so that a TODO inside a string is not taken for a comment.
 * JavaScript and TypeScript are read by the tokenizer in `tokenizer.ts`, which also knows regular expressions.
 */
export interface CommentSyntax {
  line: readonly string[];
  block: readonly (readonly [open: string, close: string])[];
  /** Characters that start a string. A string ends at its closing quote or at the end of the line. */
  quotes: readonly string[];
  /** `"""` and `'''` start strings that may span lines. */
  triple?: boolean;
  /** A backtick starts a raw string that may span lines. */
  backtick?: boolean;
  /** Block comments may hold block comments. */
  nested?: boolean;
  /** A line comment marker counts only at the start of a line or after a space (shell). */
  spaceBefore?: boolean;
  /** `#[` starts an attribute and not a comment (PHP 8). */
  attributeGuard?: boolean;
}

const C_LIKE: CommentSyntax = { line: ['//'], block: [['/*', '*/']], quotes: ['"', "'"] };

export interface Language {
  name: string;
  extensions: readonly string[];
  /** `js` is read by the JavaScript tokenizer, the others by `scanComments`. */
  syntax: 'js' | CommentSyntax;
}

export const LANGUAGES: readonly Language[] = [
  { name: 'JavaScript', extensions: ['js', 'jsx', 'mjs', 'cjs'], syntax: 'js' },
  { name: 'TypeScript', extensions: ['ts', 'tsx', 'mts', 'cts'], syntax: 'js' },
  { name: 'Python', extensions: ['py', 'pyw'], syntax: { line: ['#'], block: [], quotes: ['"', "'"], triple: true } },
  { name: 'Ruby', extensions: ['rb', 'rake', 'gemspec'], syntax: { line: ['#'], block: [], quotes: ['"', "'"] } },
  { name: 'Shell', extensions: ['sh', 'bash', 'zsh'], syntax: { line: ['#'], block: [], quotes: ['"', "'"], spaceBefore: true } },
  { name: 'Go', extensions: ['go'], syntax: { ...C_LIKE, backtick: true } },
  { name: 'Rust', extensions: ['rs'], syntax: { line: ['//'], block: [['/*', '*/']], quotes: ['"'], nested: true } },
  { name: 'C', extensions: ['c', 'h'], syntax: C_LIKE },
  { name: 'C++', extensions: ['cc', 'cpp', 'cxx', 'hpp', 'hh', 'hxx'], syntax: C_LIKE },
  { name: 'Objective-C', extensions: ['m', 'mm'], syntax: C_LIKE },
  { name: 'Java', extensions: ['java'], syntax: { ...C_LIKE, triple: true } },
  { name: 'Kotlin', extensions: ['kt', 'kts'], syntax: { ...C_LIKE, triple: true, nested: true } },
  { name: 'Scala', extensions: ['scala'], syntax: { ...C_LIKE, triple: true, nested: true } },
  { name: 'C#', extensions: ['cs'], syntax: C_LIKE },
  { name: 'Swift', extensions: ['swift'], syntax: { ...C_LIKE, triple: true, nested: true } },
  { name: 'Dart', extensions: ['dart'], syntax: { ...C_LIKE, triple: true } },
  { name: 'PHP', extensions: ['php'], syntax: { line: ['//', '#'], block: [['/*', '*/']], quotes: ['"', "'"], attributeGuard: true } },
  { name: 'Lua', extensions: ['lua'], syntax: { line: ['--'], block: [['--[[', ']]']], quotes: ['"', "'"] } },
  { name: 'SQL', extensions: ['sql'], syntax: { line: ['--'], block: [['/*', '*/']], quotes: ["'"] } },
  { name: 'Haskell', extensions: ['hs'], syntax: { line: ['--'], block: [['{-', '-}']], quotes: ['"'], nested: true } },
  { name: 'Elixir', extensions: ['ex', 'exs'], syntax: { line: ['#'], block: [], quotes: ['"', "'"], triple: true } },
  { name: 'R', extensions: ['r'], syntax: { line: ['#'], block: [], quotes: ['"', "'"] } },
  { name: 'Perl', extensions: ['pl', 'pm'], syntax: { line: ['#'], block: [], quotes: ['"', "'"] } },
  { name: 'Julia', extensions: ['jl'], syntax: { line: ['#'], block: [['#=', '=#']], quotes: ['"'], triple: true, nested: true } },
];

const BY_EXTENSION = new Map<string, Language>(LANGUAGES.flatMap((l) => l.extensions.map((e) => [e, l] as const)));

/** The language of a file, from the ending of its name, or null for anything that is not source code we know. */
export function languageOf(path: string): Language | null {
  const base = path.slice(path.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return null;
  return BY_EXTENSION.get(base.slice(dot + 1).toLowerCase()) ?? null;
}

const NOT_OURS_DIRS = /(^|\/)(node_modules|vendor|third_party|target|dist|build|out|coverage|venv|\.venv|site-packages|__pycache__|\.next|\.nuxt|\.git|\.cache|\.turbo|Pods|bower_components|generated)\//;
const GENERATED_FILE = /(\.min\.[cm]?js|\.pb\.go|\.pb\.gw\.go|_pb2(_grpc)?\.py|\.generated\.[a-z]+|\.g\.dart|\.designer\.cs)$/;

/** A source code file that people wrote, in a language that Reap can read comments in. Build output, vendored code and generated code are left out. */
export function isCodePath(path: string): boolean {
  if (NOT_OURS_DIRS.test(path) || GENERATED_FILE.test(path)) return false;
  return languageOf(path) !== null;
}

function skipString(src: string, start: number): number {
  const quote = src[start];
  let j = start + 1;
  while (j < src.length) {
    const ch = src[j];
    if (ch === '\\') j += 2;
    else if (ch === quote) return j + 1;
    else if (ch === '\n') return j;
    else j++;
  }
  return src.length;
}

/** Comments of a file in a language other than JavaScript or TypeScript. Never throws, whatever the text. */
export function scanComments(src: string, syn: CommentSyntax): Comment[] {
  const out: Comment[] = [];
  const n = src.length;
  let i = 0;
  while (i < n) {
    let consumed = false;
    for (const [open, close] of syn.block) {
      if (!src.startsWith(open, i)) continue;
      let depth = 1;
      let j = i + open.length;
      while (j < n && depth > 0) {
        if (syn.nested && src.startsWith(open, j)) {
          depth++;
          j += open.length;
        } else if (src.startsWith(close, j)) {
          depth--;
          j += close.length;
        } else j++;
      }
      out.push({ text: src.slice(i + open.length, depth === 0 ? j - close.length : j), offset: i + open.length });
      i = j;
      consumed = true;
      break;
    }
    if (consumed) continue;
    for (const marker of syn.line) {
      if (!src.startsWith(marker, i)) continue;
      if (syn.spaceBefore && i > 0 && !/\s/.test(src[i - 1] as string)) continue;
      if (syn.attributeGuard && marker === '#' && src[i + 1] === '[') continue;
      let e = i + marker.length;
      while (e < n && src[e] !== '\n') e++;
      out.push({ text: src.slice(i + marker.length, e), offset: i + marker.length });
      i = e;
      consumed = true;
      break;
    }
    if (consumed) continue;
    const c = src[i] as string;
    if (syn.triple && (src.startsWith('"""', i) || src.startsWith("'''", i))) {
      const end = src.indexOf(src.slice(i, i + 3), i + 3);
      i = end < 0 ? n : end + 3;
    } else if (syn.quotes.includes(c)) {
      i = skipString(src, i);
    } else if (syn.backtick && c === '`') {
      const end = src.indexOf('`', i + 1);
      i = end < 0 ? n : end + 1;
    } else {
      i++;
    }
  }
  return out;
}
