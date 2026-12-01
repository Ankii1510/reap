'use client';

import { useState } from 'react';
import { KIND_LABEL, KIND_ORDER, type Finding, type FindingKind } from '@/src/analyzer';
import { KindIcon } from './icons';

/** How many creatures of one kind are drawn before the rest sit behind a button. */
const SHOWN = 36;

const ZONE: Record<FindingKind, { text: string; border: string; selected: string }> = {
  'unused-file': { text: 'text-violet', border: 'border-violet', selected: 'bg-surface2 border-violet' },
  'vulnerable-dependency': { text: 'text-alive', border: 'border-alive', selected: 'bg-surface2 border-alive' },
  'oversized-file': { text: 'text-ember', border: 'border-ember', selected: 'bg-surface2 border-ember' },
  'old-comment': { text: 'text-warn', border: 'border-warn', selected: 'bg-surface2 border-warn' },
};

interface Props {
  findings: readonly Finding[];
  selectedId: string | null;
  onSelect: (f: Finding) => void;
}

/** The graveyard. Every finding is a button, grouped by what kind of creature it is. */
export function GraveyardMap({ findings, selectedId, onSelect }: Props) {
  const [expanded, setExpanded] = useState<ReadonlySet<FindingKind>>(new Set());

  return (
    <div className="relative overflow-hidden rounded-3xl border-2 border-edge bg-linear-to-b from-surface2 via-surface to-bg p-4 sm:p-6">
      <div className="relative grid gap-6 2xl:grid-cols-2">
        {KIND_ORDER.map((kind) => {
          const items = findings.filter((f) => f.kind === kind);
          const label = KIND_LABEL[kind];
          const open = expanded.has(kind);
          const visible = open ? items : items.slice(0, SHOWN);
          const z = ZONE[kind];
          return (
            <section key={kind} aria-labelledby={`zone-${kind}`} className="rounded-2xl border border-edge bg-bg/60 p-3 sm:p-4">
              <h2 id={`zone-${kind}`} className={`flex items-baseline justify-between gap-3 font-display text-lg ${z.text}`}>
                <span>{label.what}</span>
                <span className="text-sm text-muted">
                  {items.length} {items.length === 1 ? label.creature.toLowerCase() : label.plural.toLowerCase()}
                </span>
              </h2>
              {items.length === 0 ? (
                <p className="mt-6 pb-4 text-sm text-muted">Nothing is buried here.</p>
              ) : (
                <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(6.75rem,1fr))] gap-2">
                  {visible.map((f, index) => {
                    const selected = f.id === selectedId;
                    return (
                      <li key={f.id} className="necro-pop" style={{ '--i': index } as React.CSSProperties}>
                        <button
                          type="button"
                          onClick={() => onSelect(f)}
                          aria-pressed={selected}
                          aria-label={`${label.creature}: ${f.title}${f.line ? `, line ${f.line}` : ''}`}
                          className={`necro-creature flex h-full w-full flex-col items-center gap-1 rounded-xl border-2 p-2 text-center transition-colors hover:bg-surface2 ${selected ? `${z.selected} necro-selected` : 'border-transparent'}`}
                        >
                          <span className="necro-float" style={{ '--d': index % 7 } as React.CSSProperties}>
                            <KindIcon kind={kind} className="h-12 w-11" />
                          </span>
                          <span className="w-full break-words text-xs leading-tight text-text [overflow-wrap:anywhere]">{f.title.length > 34 ? `${f.title.slice(0, 33)}…` : f.title}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {items.length > SHOWN ? (
                <button
                  type="button"
                  onClick={() => setExpanded((prev) => (open ? new Set([...prev].filter((k) => k !== kind)) : new Set(prev).add(kind)))}
                  aria-expanded={open}
                  className="mt-3 rounded-lg border-2 border-edge-strong px-3 py-1.5 text-sm font-semibold text-text hover:border-violet hover:text-violet"
                >
                  {open ? 'Show fewer' : `Show all ${items.length}`}
                </button>
              ) : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}
