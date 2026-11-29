import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrast, PALETTE, type PaletteKey } from './palette';

const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');

describe('contrast math', () => {
  it('matches known values', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 1);
  });
});

describe('palette', () => {
  it('is the same in the stylesheet', () => {
    for (const [key, value] of Object.entries(PALETTE)) {
      const name = key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
      expect(css, key).toContain(`--color-${name}: ${value};`);
    }
  });

  const surfaces: PaletteKey[] = ['bg', 'surface', 'surface2'];

  it('gives all body text at least 4.5:1 on every surface (WCAG AA)', () => {
    for (const text of ['text', 'muted'] as PaletteKey[]) {
      for (const s of surfaces) expect(contrast(PALETTE[text], PALETTE[s]), `${text} on ${s}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('gives colored text and status colors at least 4.5:1 on every surface', () => {
    for (const text of ['ember', 'alive', 'danger', 'warn', 'violet'] as PaletteKey[]) {
      for (const s of surfaces) expect(contrast(PALETTE[text], PALETTE[s]), `${text} on ${s}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps button text readable on the button color', () => {
    for (const fill of ['ember', 'alive'] as PaletteKey[]) {
      expect(contrast(PALETTE.ink, PALETTE[fill]), `ink on ${fill}`).toBeGreaterThanOrEqual(7);
    }
  });

  it('gives form borders and the focus ring at least 3:1 (WCAG non-text contrast)', () => {
    for (const s of surfaces) {
      expect(contrast(PALETTE.edgeStrong, PALETTE[s]), `border on ${s}`).toBeGreaterThanOrEqual(3);
      expect(contrast(PALETTE.violet, PALETTE[s]), `focus ring on ${s}`).toBeGreaterThanOrEqual(3);
    }
  });
});
