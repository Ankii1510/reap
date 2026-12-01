import { tokenize, type Token } from './tokenizer';

const CLAUSE_PUNCTUATION = new Set(['{', '}', ',', '*']);
const CLAUSE_LIMIT = 400;

/**
 * Module specifiers that a source file loads: `import x from 'a'`, `import 'a'`, `export * from 'a'`,
 * `require('a')` and `import('a')`. Specifiers built at run time (`require(name)`) cannot be seen.
 * Results are in order of appearance, without duplicates.
 */
export function extractSpecifiers(source: string): string[] {
  const { tokens } = tokenize(source);
  const found: string[] = [];
  const add = (s: string): void => {
    if (!found.includes(s)) found.push(s);
  };

  /** After `import` or `export`: skip names, braces and commas up to `from 'x'`. */
  const clause = (start: number): void => {
    for (let j = start; j < tokens.length && j < start + CLAUSE_LIMIT; j++) {
      const tok = tokens[j] as Token;
      if (tok.t === 'id') {
        const next = tokens[j + 1];
        if (tok.v === 'from' && next?.t === 'str') {
          add(next.v);
          return;
        }
        continue;
      }
      if (tok.t === 'p' && CLAUSE_PUNCTUATION.has(tok.v)) continue;
      return;
    }
  };

  for (let k = 0; k < tokens.length; k++) {
    const tok = tokens[k] as Token;
    if (tok.t !== 'id') continue;
    if (tokens[k - 1]?.v === '.') continue;
    const next = tokens[k + 1];
    if (tok.v === 'import') {
      if (next?.t === 'str') add(next.v);
      else if (next?.v === '(' && tokens[k + 2]?.t === 'str') add((tokens[k + 2] as Token).v);
      else if (next?.v !== '.') clause(k + 1);
    } else if (tok.v === 'export') {
      clause(k + 1);
    } else if (tok.v === 'require' && next?.v === '(' && tokens[k + 2]?.t === 'str') {
      add((tokens[k + 2] as Token).v);
    }
  }
  return found;
}

/** The npm package that a bare specifier points to (`@scope/pkg/sub` gives `@scope/pkg`), or null for relative paths and Node built-ins. */
export function packageOf(specifier: string): string | null {
  if (specifier.startsWith('.') || specifier.startsWith('/') || specifier.startsWith('node:')) return null;
  const parts = specifier.split('/');
  if (specifier.startsWith('@')) return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : null;
  return parts[0] || null;
}
