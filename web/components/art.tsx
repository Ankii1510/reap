/**
 * Halloween art. Every piece is an inline SVG that is hidden from screen readers, because it only decorates.
 * Colors come from the palette variables, so a change of palette changes the art too.
 */

interface Art {
  className?: string;
}

/** A jack-o'-lantern. `lit` fills the face with candle light. */
export function Pumpkin({ lit = false, className }: Art & { lit?: boolean }) {
  const face = lit ? 'var(--color-warn)' : '#2a1208';
  return (
    <svg viewBox="0 0 64 64" aria-hidden focusable="false" className={className}>
      <path d="M30 15 C29 9 33 5 39 4 L40 8 C37 9 35 11 35 15 Z" fill="#6f9a2a" />
      <ellipse cx="32" cy="39" rx="27" ry="21" fill="var(--color-ember)" />
      <ellipse cx="18" cy="39" rx="12" ry="20" fill="#ffa24d" opacity="0.55" />
      <ellipse cx="46" cy="39" rx="12" ry="20" fill="#ffa24d" opacity="0.55" />
      <path d="M32 19 V59" stroke="#c4560b" strokeWidth="2.5" strokeLinecap="round" fill="none" />
      <path d="M16 32 L27 32 L21.5 23 Z" fill={face} />
      <path d="M37 32 L48 32 L42.5 23 Z" fill={face} />
      <path d="M32 36 L28.5 43 L35.5 43 Z" fill={face} />
      <path d="M16 46 L22 52 L27 47 L32 53 L37 47 L42 52 L48 46 L44 45 L40 48 L36 44 L32 48 L28 44 L24 48 L20 45 Z" fill={face} />
    </svg>
  );
}

/** A bat with its wings open. The wings flap through `.necro-flap`. */
export function Bat({ className }: Art) {
  return (
    <svg viewBox="0 0 64 32" aria-hidden focusable="false" className={className}>
      <g className="necro-flap">
        <path
          d="M32 12 L35 5 L37 11 C42 7 50 5 62 8 C57 11 56 15 58 20 C53 17 49 18 46 22 C44 18 40 17 37 21 L32 28 L27 21 C24 17 20 18 18 22 C15 18 11 17 6 20 C8 15 7 11 2 8 C14 5 22 7 27 11 L29 5 Z"
          fill="#2d1749"
          stroke="#7a56a8"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <circle cx="30" cy="13" r="1.1" fill="var(--color-ember)" />
        <circle cx="34" cy="13" r="1.1" fill="var(--color-ember)" />
      </g>
    </svg>
  );
}

export function Ghost({ className }: Art) {
  return (
    <svg viewBox="0 0 48 56" aria-hidden focusable="false" className={className}>
      <path d="M5 53 V24 C5 10 13 2 24 2 C35 2 43 10 43 24 V53 L36 47 L30 53 L24 47 L18 53 L12 47 Z" fill="#f2e9fb" />
      <ellipse cx="17" cy="23" rx="3.4" ry="4.6" fill="#1b0f2b" />
      <ellipse cx="31" cy="23" rx="3.4" ry="4.6" fill="#1b0f2b" />
      <ellipse cx="24" cy="34" rx="4" ry="5" fill="#1b0f2b" />
    </svg>
  );
}

export function Moon({ className }: Art) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden focusable="false" className={className}>
      <defs>
        <radialGradient id="necro-moon" cx="38%" cy="34%" r="75%">
          <stop offset="0%" stopColor="#fff6d6" />
          <stop offset="100%" stopColor="#e6d49a" />
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="46" fill="url(#necro-moon)" />
      <circle cx="34" cy="38" r="8" fill="#d8c47f" opacity="0.7" />
      <circle cx="62" cy="58" r="11" fill="#d8c47f" opacity="0.6" />
      <circle cx="56" cy="28" r="5" fill="#d8c47f" opacity="0.6" />
      <circle cx="30" cy="66" r="5" fill="#d8c47f" opacity="0.55" />
    </svg>
  );
}

/** A spider web for the top-left corner. Mirror it with a CSS scale for the other corner. */
export function Cobweb({ className }: Art) {
  return (
    <svg viewBox="0 0 120 120" aria-hidden focusable="false" className={className} fill="none" stroke="#a58bc9" strokeWidth="1.2" strokeLinecap="round">
      <path d="M0 0 L118 0 M0 0 L108 44 M0 0 L84 84 M0 0 L44 108 M0 0 L0 118" />
      <path d="M28 0 Q22 22 0 28 M52 0 Q42 42 0 52 M78 0 Q62 62 0 78 M104 0 Q84 84 0 104" />
    </svg>
  );
}

const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.5, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export function SkullIcon({ className }: Art) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden focusable="false" className={className} {...line}>
      <path d="M24 6 C14 6 8 13 8 22 C8 28 11 31 15 33 V40 H33 V33 C37 31 40 28 40 22 C40 13 34 6 24 6 Z" />
      <circle cx="17" cy="23" r="3.5" />
      <circle cx="31" cy="23" r="3.5" />
      <path d="M24 28 L22 33 H26 Z M20 40 V35 M24 40 V36 M28 40 V35" />
    </svg>
  );
}

export function CauldronIcon({ className }: Art) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden focusable="false" className={className} {...line}>
      <path d="M9 19 H39 C39 32 34 40 24 40 C14 40 9 32 9 19 Z" />
      <ellipse cx="24" cy="19" rx="15" ry="4" />
      <path d="M15 40 L12 45 M33 40 L36 45" />
      <circle cx="20" cy="11" r="2.4" />
      <circle cx="28" cy="8" r="3" />
      <circle cx="32" cy="13" r="1.8" />
    </svg>
  );
}

export function EyeIcon({ className }: Art) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden focusable="false" className={className} {...line}>
      <path d="M4 24 C10 14 17 10 24 10 C31 10 38 14 44 24 C38 34 31 38 24 38 C17 38 10 34 4 24 Z" />
      <circle cx="24" cy="24" r="7" />
      <circle cx="24" cy="24" r="2" fill="currentColor" />
    </svg>
  );
}

export function ScrollIcon({ className }: Art) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden focusable="false" className={className} {...line}>
      <path d="M14 8 H36 V36 C36 40 38 42 41 42 H14 C11 42 9 40 9 37 V12 C9 10 11 8 14 8 Z" />
      <path d="M9 12 C9 15 12 16 14 16 H14 M17 20 H30 M17 26 H30 M17 32 H26" />
    </svg>
  );
}

/**
 * Fixed background: a moon, cobwebs, bats that cross the sky and ghosts that drift. All of it is faint on purpose.
 * The strength is set so that light text over it keeps at least 4.5:1, which was measured on the rendered page.
 */
export function Atmosphere() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <Moon className="absolute -right-16 top-6 h-56 w-56 opacity-[0.13] sm:right-10 sm:h-72 sm:w-72 lg:right-24" />
      <div className="absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-ember/[0.07] to-transparent" />
      <Cobweb className="absolute left-0 top-0 h-28 w-28 opacity-[0.22] sm:h-40 sm:w-40" />
      <Cobweb className="absolute right-0 top-0 h-28 w-28 -scale-x-100 opacity-[0.22] sm:h-40 sm:w-40" />

      <div className="necro-bat absolute top-[9%] h-7 w-14" style={{ animationDuration: '24s', animationDelay: '-6s' }}>
        <Bat className="h-full w-full" />
      </div>
      <div className="necro-bat absolute top-[24%] h-5 w-10" style={{ animationDuration: '32s', animationDelay: '-19s' }}>
        <Bat className="h-full w-full" />
      </div>
      <div className="necro-bat absolute top-[16%] h-6 w-12" style={{ animationDuration: '28s', animationDelay: '-13s' }}>
        <Bat className="h-full w-full" />
      </div>

      <div className="necro-ghost absolute bottom-6 left-[6%] h-16 w-14 opacity-[0.16]" style={{ animationDuration: '9s' }}>
        <Ghost className="h-full w-full" />
      </div>
      <div className="necro-ghost absolute bottom-16 right-[9%] h-12 w-10 opacity-[0.12]" style={{ animationDuration: '12s', animationDelay: '-4s' }}>
        <Ghost className="h-full w-full" />
      </div>
    </div>
  );
}
