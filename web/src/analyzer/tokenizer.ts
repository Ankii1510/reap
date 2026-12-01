/**
 * A small, forgiving tokenizer for JavaScript and TypeScript. It is not a parser. It only has to tell code from
 * comments, strings, template literals and regular expressions, so that an `import` written inside a string or a
 * comment is never mistaken for a real one. It never throws, whatever the input.
 */

export interface Token {
  t: 'id' | 'str' | 'p';
  v: string;
}

export interface Comment {
  /** Comment text without the `//` or the comment delimiters. */
  text: string;
  /** Offset of the first character of `text` in the source. */
  offset: number;
}

export interface Tokenized {
  tokens: Token[];
  comments: Comment[];
}

const REGEX_AFTER_KEYWORD = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'instanceof', 'yield', 'await']);

function isIdStart(c: string): boolean {
  return /[A-Za-z_$\u0080-\uffff]/.test(c);
}

function isIdPart(c: string): boolean {
  return /[A-Za-z0-9_$\u0080-\uffff]/.test(c);
}

function regexAllowed(prev: Token | undefined): boolean {
  if (!prev) return true;
  if (prev.t === 'str') return false;
  if (prev.t === 'id') return REGEX_AFTER_KEYWORD.has(prev.v);
  return !(prev.v === ')' || prev.v === ']' || prev.v === '/re/' || prev.v === '`');
}

/** Returns the index after a regular expression literal that starts at `i`, or -1 when it does not close on the same line. */
function regexEnd(src: string, i: number): number {
  let inClass = false;
  for (let j = i + 1; j < src.length; j++) {
    const ch = src[j];
    if (ch === '\n') return -1;
    if (ch === '\\') {
      j++;
    } else if (ch === '[') {
      inClass = true;
    } else if (ch === ']') {
      inClass = false;
    } else if (ch === '/' && !inClass) {
      let k = j + 1;
      while (k < src.length && /[a-z]/i.test(src[k] as string)) k++;
      return k;
    }
  }
  return -1;
}

/** Reads a quoted string. An unterminated string stops at the end of its line, so one stray apostrophe in JSX text does little harm. */
function readString(src: string, i: number): { value: string; end: number } {
  const quote = src[i];
  let value = '';
  let j = i + 1;
  while (j < src.length) {
    const ch = src[j] as string;
    if (ch === '\\') {
      value += src[j + 1] ?? '';
      j += 2;
      continue;
    }
    if (ch === quote) return { value, end: j + 1 };
    if (ch === '\n') return { value, end: j };
    value += ch;
    j++;
  }
  return { value, end: src.length };
}

function skipInterpolation(src: string, start: number): number {
  let depth = 1;
  let j = start;
  while (j < src.length) {
    const ch = src[j] as string;
    if (ch === '{') {
      depth++;
      j++;
    } else if (ch === '}') {
      depth--;
      j++;
      if (depth === 0) return j;
    } else if (ch === '`') {
      j = readTemplate(src, j).end;
    } else if (ch === '"' || ch === "'") {
      j = readString(src, j).end;
    } else {
      j++;
    }
  }
  return src.length;
}

function readTemplate(src: string, i: number): { value: string; plain: boolean; end: number } {
  let value = '';
  let plain = true;
  let j = i + 1;
  while (j < src.length) {
    const ch = src[j] as string;
    if (ch === '\\') {
      value += src[j + 1] ?? '';
      j += 2;
    } else if (ch === '`') {
      return { value, plain, end: j + 1 };
    } else if (ch === '$' && src[j + 1] === '{') {
      plain = false;
      j = skipInterpolation(src, j + 2);
    } else {
      value += ch;
      j++;
    }
  }
  return { value, plain, end: src.length };
}

export function tokenize(src: string): Tokenized {
  const tokens: Token[] = [];
  const comments: Comment[] = [];
  const n = src.length;
  let i = 0;
  while (i < n) {
    const c = src[i] as string;
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++;
      continue;
    }
    if (c === '/') {
      const d = src[i + 1];
      if (d === '/') {
        let e = i + 2;
        while (e < n && src[e] !== '\n') e++;
        comments.push({ text: src.slice(i + 2, e), offset: i + 2 });
        i = e;
        continue;
      }
      if (d === '*') {
        const close = src.indexOf('*/', i + 2);
        const e = close < 0 ? n : close;
        comments.push({ text: src.slice(i + 2, e), offset: i + 2 });
        i = close < 0 ? n : close + 2;
        continue;
      }
      if (regexAllowed(tokens[tokens.length - 1])) {
        const end = regexEnd(src, i);
        if (end > 0) {
          tokens.push({ t: 'p', v: '/re/' });
          i = end;
          continue;
        }
      }
      tokens.push({ t: 'p', v: '/' });
      i++;
      continue;
    }
    if (c === '"' || c === "'") {
      const r = readString(src, i);
      tokens.push({ t: 'str', v: r.value });
      i = r.end;
      continue;
    }
    if (c === '`') {
      const r = readTemplate(src, i);
      tokens.push(r.plain ? { t: 'str', v: r.value } : { t: 'p', v: '`' });
      i = r.end;
      continue;
    }
    if (isIdStart(c)) {
      let j = i + 1;
      while (j < n && isIdPart(src[j] as string)) j++;
      tokens.push({ t: 'id', v: src.slice(i, j) });
      i = j;
      continue;
    }
    tokens.push({ t: 'p', v: c });
    i++;
  }
  return { tokens, comments };
}
