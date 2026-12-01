import { tokenize } from './tokenizer';

/** Files with more lines than this count as oversized. */
export const MAX_LINES = 400;

/** A comment older than this many days counts as old. */
export const OLD_DAYS = 365;

/** Number of lines of a text. A final line break does not start a new line. */
export function countLines(text: string): number {
  if (text === '') return 0;
  const breaks = text.split('\n').length - 1;
  return text.endsWith('\n') ? breaks : breaks + 1;
}

export function isOversized(text: string, max = MAX_LINES): boolean {
  return countLines(text) > max;
}

export interface Marker {
  tag: 'TODO' | 'FIXME' | 'HACK';
  /** 1-based line. */
  line: number;
  /** The comment line, trimmed and shortened. */
  text: string;
}

const MARKER = /\b(TODO|FIXME|HACK)\b/;
const MAX_TEXT = 140;

/** TODO, FIXME and HACK words inside comments, one entry per comment line. The same words in strings or code are ignored. */
export function findMarkers(source: string): Marker[] {
  const { comments } = tokenize(source);
  const out: Marker[] = [];
  for (const c of comments) {
    let offset = c.offset;
    for (const raw of c.text.split('\n')) {
      const m = MARKER.exec(raw);
      if (m) {
        let line = 1;
        for (let i = 0; i < offset && i < source.length; i++) if (source.charCodeAt(i) === 10) line++;
        const text = raw.replace(/^[\s*/]+/, '').trim();
        out.push({ tag: m[1] as Marker['tag'], line, text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text });
      }
      offset += raw.length + 1;
    }
  }
  return out;
}

const DAY_MS = 86_400_000;

/** Whole days between two dates, never negative. */
export function ageInDays(then: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - then.getTime()) / DAY_MS));
}

export function isOld(then: Date, now: Date, days = OLD_DAYS): boolean {
  return ageInDays(then, now) > days;
}
