/** A unified diff that `git apply` accepts. Written for small edits to a file, which is what the codemod produces. */

const CONTEXT = 3;
/** Above this many cells the middle part is shown as one removed block and one added block. */
const MAX_CELLS = 4_000_000;

interface Op {
  t: ' ' | '-' | '+';
  line: string;
  /** Position in the old and in the new file, 0-based, for the lines that exist there. */
  a: number;
  b: number;
}

function split(text: string): { lines: string[]; noEol: boolean } {
  if (text === '') return { lines: [], noEol: false };
  const lines = text.split('\n');
  const noEol = lines[lines.length - 1] !== '';
  if (!noEol) lines.pop();
  return { lines, noEol };
}

function lcsOps(a: string[], b: string[], offsetA: number, offsetB: number): Op[] {
  const n = a.length;
  const m = b.length;
  const ops: Op[] = [];
  if (n * m > MAX_CELLS) {
    a.forEach((line, i) => ops.push({ t: '-', line, a: offsetA + i, b: -1 }));
    b.forEach((line, j) => ops.push({ t: '+', line, a: -1, b: offsetB + j }));
    return ops;
  }
  const w = m + 1;
  const table = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * w + j] = a[i] === b[j] ? (table[(i + 1) * w + j + 1] as number) + 1 : Math.max(table[(i + 1) * w + j] as number, table[i * w + j + 1] as number);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ t: ' ', line: a[i] as string, a: offsetA + i, b: offsetB + j });
      i++;
      j++;
    } else if ((table[(i + 1) * w + j] as number) >= (table[i * w + j + 1] as number)) {
      ops.push({ t: '-', line: a[i] as string, a: offsetA + i, b: -1 });
      i++;
    } else {
      ops.push({ t: '+', line: b[j] as string, a: -1, b: offsetB + j });
      j++;
    }
  }
  for (; i < n; i++) ops.push({ t: '-', line: a[i] as string, a: offsetA + i, b: -1 });
  for (; j < m; j++) ops.push({ t: '+', line: b[j] as string, a: -1, b: offsetB + j });
  return ops;
}

/** The unified diff from `before` to `after` for one file. Returns an empty string when they are equal. */
export function unifiedDiff(path: string, before: string, after: string): string {
  if (before === after) return '';
  const A = split(before);
  const B = split(after);
  const a = A.lines;
  const b = B.lines;
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;

  const ops: Op[] = [];
  for (let i = 0; i < p; i++) ops.push({ t: ' ', line: a[i] as string, a: i, b: i });
  ops.push(...lcsOps(a.slice(p, a.length - s), b.slice(p, b.length - s), p, p));
  for (let k = s; k > 0; k--) ops.push({ t: ' ', line: a[a.length - k] as string, a: a.length - k, b: b.length - k });

  // A line with the same text that has a line break on one side and none on the other counts as changed.
  for (let idx = 0; idx < ops.length; idx++) {
    const o = ops[idx] as Op;
    if (o.t !== ' ') continue;
    const oldNoEol = A.noEol && o.a === a.length - 1;
    const newNoEol = B.noEol && o.b === b.length - 1;
    if (oldNoEol !== newNoEol) ops.splice(idx, 1, { t: '-', line: o.line, a: o.a, b: -1 }, { t: '+', line: o.line, a: -1, b: o.b });
  }
  const changed: number[] = [];
  ops.forEach((o, idx) => {
    if (o.t !== ' ') changed.push(idx);
  });

  const out: string[] = [`--- a/${path}`, `+++ b/${path}`];
  let k = 0;
  while (k < changed.length) {
    let end = k;
    while (end + 1 < changed.length && (changed[end + 1] as number) - (changed[end] as number) <= 2 * CONTEXT + 1) end++;
    const from = Math.max(0, (changed[k] as number) - CONTEXT);
    const to = Math.min(ops.length - 1, (changed[end] as number) + CONTEXT);
    const slice = ops.slice(from, to + 1);
    const oldCount = slice.filter((o) => o.t !== '+').length;
    const newCount = slice.filter((o) => o.t !== '-').length;
    const firstOld = slice.find((o) => o.a >= 0);
    const firstNew = slice.find((o) => o.b >= 0);
    // A side with no lines (the file was or became empty) starts at 0.
    const oldStart = firstOld ? firstOld.a + 1 : 0;
    const newStart = firstNew ? firstNew.b + 1 : 0;
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const o of slice) {
      out.push(o.t + o.line);
      const lastOld = o.a === a.length - 1 && o.t !== '+' && A.noEol;
      const lastNew = o.b === b.length - 1 && o.t !== '-' && B.noEol;
      if (lastOld || lastNew) out.push('\\ No newline at end of file');
    }
    k = end + 1;
  }
  return `${out.join('\n')}\n`;
}
