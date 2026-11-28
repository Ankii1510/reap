export type ExportKind = 'function' | 'class' | 'object' | 'value';

export interface ExportInfo {
  name: string;
  kind: ExportKind;
  arity: number;
}

export interface ExportDiff {
  removed: string[];
  added: string[];
  changedArity: { name: string; before: number; after: number }[];
  changedKind: { name: string; before: ExportKind; after: ExportKind }[];
}

const byName = (a: { name: string }, b: { name: string }): number => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/** Compares two export lists. Output is sorted by name, so equal inputs always give equal diffs. */
export function diffExports(before: ExportInfo[], after: ExportInfo[]): ExportDiff {
  const b = new Map(before.map((e) => [e.name, e]));
  const a = new Map(after.map((e) => [e.name, e]));
  const diff: ExportDiff = { removed: [], added: [], changedArity: [], changedKind: [] };

  for (const e of [...b.values()].sort(byName)) {
    const next = a.get(e.name);
    if (!next) diff.removed.push(e.name);
    else if (next.kind !== e.kind) diff.changedKind.push({ name: e.name, before: e.kind, after: next.kind });
    else if (e.kind === 'function' && next.arity !== e.arity) {
      diff.changedArity.push({ name: e.name, before: e.arity, after: next.arity });
    }
  }
  for (const e of [...a.values()].sort(byName)) if (!b.has(e.name)) diff.added.push(e.name);
  return diff;
}
