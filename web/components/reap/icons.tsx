import type { FindingKind } from '@/src/analyzer';

interface Art {
  className?: string;
}

export function Tombstone({ className }: Art) {
  return (
    <svg viewBox="0 0 48 56" className={className} aria-hidden focusable="false">
      <path d="M8 52V22C8 12 15 5 24 5s16 7 16 17v30z" fill="#2a1a3d" stroke="#cfb0ff" strokeWidth="2.5" strokeLinejoin="round" />
      <path className="necro-pulse" d="M24 16v16M17 23h14" stroke="#cfb0ff" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M4 52h40" stroke="#4b2f6b" strokeWidth="3" strokeLinecap="round" />
      <path d="M13 46c3-2 5 1 8-1" stroke="#4b2f6b" strokeWidth="2" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function Zombie({ className }: Art) {
  return (
    <svg viewBox="0 0 48 56" className={className} aria-hidden focusable="false">
      <path d="M6 54c1-9 8-13 18-13s17 4 18 13z" fill="#2a1a3d" stroke="#8cf25c" strokeWidth="2.5" strokeLinejoin="round" />
      <rect x="12" y="8" width="24" height="26" rx="9" fill="#27401b" stroke="#8cf25c" strokeWidth="2.5" />
      <circle cx="19" cy="20" r="3.4" fill="#0d0714" stroke="#8cf25c" strokeWidth="1.5" />
      <circle cx="30" cy="19" r="2.2" fill="#8cf25c" />
      <path d="M18 29h12" stroke="#8cf25c" strokeWidth="2" strokeLinecap="round" strokeDasharray="2.5 2.5" />
      <g className="necro-arms"><path d="M12 38l-8-8M36 38l8-8" stroke="#8cf25c" strokeWidth="3" strokeLinecap="round" /></g>
    </svg>
  );
}

export function HauntedHouse({ className }: Art) {
  return (
    <svg viewBox="0 0 56 56" className={className} aria-hidden focusable="false">
      <path d="M6 54V26L28 8l22 18v28z" fill="#2a1a3d" stroke="#ff8a2b" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M2 28L28 6l26 22" fill="none" stroke="#ff8a2b" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M40 14V6h6v14" fill="none" stroke="#ff8a2b" strokeWidth="2.5" strokeLinejoin="round" />
      <rect className="necro-window" x="14" y="30" width="9" height="11" rx="1.5" fill="#ffd447" />
      <rect className="necro-window necro-window-b" x="33" y="30" width="9" height="11" rx="1.5" fill="#ffd447" />
      <path d="M23 54V46c0-3 2-5 5-5s5 2 5 5v8z" fill="#0d0714" stroke="#ff8a2b" strokeWidth="2" />
    </svg>
  );
}

export function GhostFigure({ className }: Art) {
  return (
    <svg viewBox="0 0 48 56" className={className} aria-hidden focusable="false">
      <path d="M8 52V24C8 13 15 5 24 5s16 8 16 19v28l-5.3-5-5.4 5-5.3-5-5.3 5-5.4-5z" fill="#f6eefc" fillOpacity="0.9" stroke="#cfb0ff" strokeWidth="2.5" strokeLinejoin="round" />
      <circle cx="18" cy="24" r="3.2" fill="#0d0714" />
      <circle cx="30" cy="24" r="3.2" fill="#0d0714" />
      <ellipse cx="24" cy="34" rx="3.4" ry="4.4" fill="#0d0714" />
    </svg>
  );
}

const ICONS: Record<FindingKind, (p: Art) => React.JSX.Element> = {
  'unused-file': Tombstone,
  'vulnerable-dependency': Zombie,
  'oversized-file': HauntedHouse,
  'old-comment': GhostFigure,
};

export function KindIcon({ kind, className }: Art & { kind: FindingKind }) {
  const Icon = ICONS[kind];
  return <Icon className={className} />;
}
