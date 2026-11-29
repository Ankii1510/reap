/**
 * Colors of the interface. `app/globals.css` repeats these values as CSS variables, and a test keeps
 * both in step and checks the WCAG contrast of every text and control pair.
 */
export const PALETTE = {
  bg: '#0c0a12',
  surface: '#15121f',
  surface2: '#1e1a2e',
  /** Decorative lines. */
  edge: '#3a3452',
  /** Borders of inputs and buttons, which need 3:1 against their background. */
  edgeStrong: '#8b83a8',
  text: '#efeaf8',
  muted: '#b9b2d0',
  ember: '#ff9a52',
  alive: '#6ee7a8',
  danger: '#ff8499',
  warn: '#ffd166',
  violet: '#c1adff',
  /** Dark text for use on `ember` and `alive` buttons. */
  ink: '#140d06',
} as const;

export type PaletteKey = keyof typeof PALETTE;

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) throw new Error(`not a #rrggbb color: ${hex}`);
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => channel(Number.parseInt(x as string, 16))) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio, from 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
