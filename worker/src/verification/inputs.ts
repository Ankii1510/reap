import fc from 'fast-check';

/**
 * JSON-safe description of a JavaScript value. Values JSON cannot hold are written as
 * `{ "$": "undef" | "nan" | "-0" | "inf" | "-inf" }`. The harness turns them back into real values.
 */
export type Tagged = null | boolean | number | string | Tagged[] | { [key: string]: Tagged };

const TAG_TEXT: Record<string, string> = {
  undef: 'undefined',
  nan: 'NaN',
  '-0': '-0',
  inf: 'Infinity',
  '-inf': '-Infinity',
};

const tag = fc.constantFrom(...Object.keys(TAG_TEXT)).map((t): Tagged => ({ $: t }));
const keys = fc.constantFrom('a', 'b', 'c', 'length', 'name', 'x');
const word = fc.oneof(
  fc.constantFrom('', ' ', 'a', 'abc', 'Hello World', 'hello wORLD', '0', '1', 'null', 'a-b_c d', '__proto__'),
  fc.string({ maxLength: 12 }),
);

const leaf: fc.Arbitrary<Tagged> = fc.oneof(
  { weight: 1, arbitrary: fc.constant<Tagged>(null) },
  { weight: 2, arbitrary: fc.boolean() },
  { weight: 4, arbitrary: fc.integer({ min: -1000, max: 1000 }) },
  { weight: 1, arbitrary: fc.constantFrom(2147483647, -2147483648, Number.MAX_SAFE_INTEGER, 0.5, -0.5, 1e21) },
  { weight: 4, arbitrary: word },
  { weight: 2, arbitrary: tag },
);
const flatArray: fc.Arbitrary<Tagged> = fc.array(leaf, { maxLength: 4 });
const nestedArray: fc.Arbitrary<Tagged> = fc.array(fc.oneof(leaf, flatArray), { maxLength: 4 });
const plainObject: fc.Arbitrary<Tagged> = fc.dictionary(keys, fc.oneof(leaf, flatArray), { maxKeys: 3 });

/** Primitives, arrays and plain objects, at most two levels deep. */
export const anyValue: fc.Arbitrary<Tagged> = fc.oneof(
  { weight: 6, arbitrary: leaf },
  { weight: 2, arbitrary: flatArray },
  { weight: 2, arbitrary: nestedArray },
  { weight: 2, arbitrary: plainObject },
);

/** Hand-picked first arguments that real libraries are often tested with. */
const CANONICAL: Tagged[] = [
  [],
  [1, [2, [3, 4]], 5],
  'hello wORLD',
  'a-b_c d',
  0,
  1,
  -1,
  null,
  { $: 'undef' },
  { a: 1, b: [2] },
  [1, 2, 'x', 3],
  [-5, 5],
];

/**
 * Argument lists for one function. Same `seed`, `arity` and `runs` always give the same list.
 * Arity 0 still gets one argument, so functions that read `arguments` are exercised.
 */
export function generateInputs(arity: number, seed: number, runs = 100): Tagged[][] {
  const n = Math.min(3, Math.max(1, Math.trunc(arity) || 1));
  const arbs = Array.from({ length: n }, () => anyValue);
  const sampled = fc.sample(fc.tuple(...arbs), { numRuns: runs, seed }) as Tagged[][];
  const canonical = CANONICAL.map((c, i): Tagged[] => [c, ...(sampled[i % Math.max(1, sampled.length)] ?? []).slice(1)]);
  return [...canonical, ...sampled];
}

export function describeTagged(t: Tagged | undefined): string {
  if (t === undefined) return 'undefined';
  if (t === null) return 'null';
  if (Array.isArray(t)) return `[${t.map(describeTagged).join(', ')}]`;
  if (typeof t === 'object') {
    const ks = Object.keys(t);
    const marker = t.$;
    if (ks.length === 1 && ks[0] === '$' && typeof marker === 'string') return TAG_TEXT[marker] ?? marker;
    return `{${ks.map((k) => `${JSON.stringify(k)}: ${describeTagged(t[k])}`).join(', ')}}`;
  }
  return typeof t === 'string' ? JSON.stringify(t) : String(t);
}

export function describeArgs(args: Tagged[]): string {
  const text = args.map(describeTagged).join(', ');
  return text.length > 200 ? `${text.slice(0, 200)}...` : text;
}
