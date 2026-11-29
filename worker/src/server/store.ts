import { randomBytes } from 'node:crypto';
import type { Phase, RitualEvent } from '@necromancer/shared';
import { redactDeep } from './redact';

export type RitualStatus = 'running' | 'done' | 'failed';

export interface RitualRecord {
  id: string;
  url: string;
  createdAt: number;
  finishedAt: number | null;
  status: RitualStatus;
  phase: Phase;
  events: RitualEvent[];
  /** Log events dropped after the cap was reached. */
  droppedLogs: number;
  patch: string | null;
  report: string | null;
  safe: boolean | null;
}

export type Subscriber = (index: number, event: RitualEvent) => void;

export interface StoreOptions {
  /** How long a finished ritual stays available. */
  ttlMs: number;
  /** Most events kept per ritual. Only `log` events are dropped beyond this. */
  maxEvents: number;
  redact: (text: string) => string;
  now?: () => number;
}

export const RITUAL_ID_RE = /^[0-9a-f]{24}$/;

/** In-memory record of rituals with replayable events. Single process only. */
export class RitualStore {
  private readonly records = new Map<string, RitualRecord>();
  private readonly subscribers = new Map<string, Set<Subscriber>>();
  private readonly now: () => number;

  constructor(private readonly opts: StoreOptions) {
    this.now = opts.now ?? Date.now;
  }

  create(url: string): RitualRecord {
    const rec: RitualRecord = {
      id: randomBytes(12).toString('hex'),
      url,
      createdAt: this.now(),
      finishedAt: null,
      status: 'running',
      phase: 'queued',
      events: [],
      droppedLogs: 0,
      patch: null,
      report: null,
      safe: null,
    };
    this.records.set(rec.id, rec);
    this.append(rec.id, { type: 'phase', phase: 'queued' });
    return rec;
  }

  get(id: string): RitualRecord | undefined {
    return this.records.get(id);
  }

  runningCount(): number {
    let n = 0;
    for (const r of this.records.values()) if (r.status === 'running') n++;
    return n;
  }

  append(id: string, event: RitualEvent): void {
    const rec = this.records.get(id);
    if (!rec || rec.status !== 'running') return;
    const clean = redactDeep(event, this.opts.redact);
    if (clean.type === 'log' && rec.events.length >= this.opts.maxEvents) {
      rec.droppedLogs++;
      return;
    }
    rec.events.push(clean);
    if (clean.type === 'phase') rec.phase = clean.phase;
    if (clean.type === 'done') {
      rec.status = 'done';
      rec.phase = 'done';
      rec.safe = clean.safe;
      rec.finishedAt = this.now();
    }
    if (clean.type === 'error') {
      rec.status = 'failed';
      rec.phase = 'failed';
      rec.finishedAt = this.now();
    }
    const index = rec.events.length - 1;
    for (const cb of this.subscribers.get(id) ?? []) cb(index, clean);
  }

  /**
   * Stores the outputs first, then announces `done`, so a client that reacts to `done` can fetch the
   * patch and report right away. Without outputs, a ritual that has no terminal event yet is marked failed.
   */
  finish(id: string, out: { patch: string; report: string; safe: boolean; revived: boolean } | null): void {
    const rec = this.records.get(id);
    if (!rec || rec.status !== 'running') return;
    if (out) {
      rec.patch = this.opts.redact(out.patch);
      rec.report = this.opts.redact(out.report);
      this.append(id, { type: 'done', reportMarkdown: rec.report, safe: out.safe, revived: out.revived });
    } else {
      this.append(id, { type: 'error', message: 'The ritual ended without a result.' });
    }
  }

  /** Replays events from `from`, then delivers new ones. Returns an unsubscribe function, or null if unknown. */
  subscribe(id: string, from: number, cb: Subscriber): (() => void) | null {
    const rec = this.records.get(id);
    if (!rec) return null;
    for (let i = Math.max(0, from); i < rec.events.length; i++) cb(i, rec.events[i] as RitualEvent);
    if (rec.status !== 'running') return () => {};
    let set = this.subscribers.get(id);
    if (!set) this.subscribers.set(id, (set = new Set()));
    set.add(cb);
    return () => {
      set.delete(cb);
    };
  }

  /** Removes finished rituals older than the TTL and stuck ones older than twice the TTL. */
  sweep(): number {
    const t = this.now();
    let removed = 0;
    for (const [id, rec] of this.records) {
      const finishedOld = rec.finishedAt !== null && t - rec.finishedAt > this.opts.ttlMs;
      const stuck = rec.finishedAt === null && t - rec.createdAt > this.opts.ttlMs * 2;
      if (finishedOld || stuck) {
        this.records.delete(id);
        this.subscribers.delete(id);
        removed++;
      }
    }
    return removed;
  }
}
