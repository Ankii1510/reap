import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { RitualEvent, VitalityScore } from '@necromancer/shared';
import { initialState, MAX_LOG_LINES, phaseSteps, repoLabel, repoShort, ritualReducer, vesselMode, type RitualState } from './ritualState';

const score = (total: number): VitalityScore => ({ total, tests: 0, vulnerabilities: 0, outdated: 0, nodeCompat: 0, freshness: 0 });
const apply = (events: RitualEvent[], from: RitualState = initialState): RitualState =>
  events.reduce((s, event, i) => ritualReducer(s, { type: 'event', index: i, event }), from);

describe('ritualReducer', () => {
  it('follows a whole ritual', () => {
    const s = apply([
      { type: 'phase', phase: 'queued' },
      { type: 'phase', phase: 'autopsy' },
      { type: 'log', level: 'info', message: 'Digging' },
      { type: 'score', when: 'before', value: score(53) },
      { type: 'phase', phase: 'ritual' },
      { type: 'iteration', n: 1, testsPassed: 5, testsFailed: 0 },
      { type: 'score', when: 'after', value: score(69) },
      { type: 'phase', phase: 'report' },
      { type: 'done', reportMarkdown: '# R', safe: true, revived: true },
    ]);
    expect(s).toMatchObject({ status: 'done', phase: 'done', safe: true, revived: true, reportMarkdown: '# R', iteration: { n: 1, passed: 5, failed: 0 } });
    expect(s.before?.total).toBe(53);
    expect(s.after?.total).toBe(69);
    expect(s.logs.map((l) => l.message)).toEqual(['Digging']);
  });

  it('ignores events it has already applied, so a replay after a reconnect changes nothing', () => {
    const events: RitualEvent[] = [
      { type: 'log', level: 'info', message: 'a' },
      { type: 'log', level: 'warn', message: 'b' },
    ];
    const once = apply(events);
    const replayed = events.reduce((s, event, i) => ritualReducer(s, { type: 'event', index: i, event }), once);
    expect(replayed).toBe(once);
    expect(replayed.logs).toHaveLength(2);
  });

  it('stops after the end and keeps the first outcome', () => {
    const done = apply([{ type: 'done', reportMarkdown: 'x', safe: false, revived: false }]);
    const later = ritualReducer(done, { type: 'event', index: 5, event: { type: 'error', message: 'late' } });
    expect(later).toBe(done);
    expect(ritualReducer(done, { type: 'connection-lost' })).toBe(done);
  });

  it('says so when the worker no longer knows the ritual, unless it already finished', () => {
    expect(ritualReducer(initialState, { type: 'gone' })).toMatchObject({ status: 'failed', error: expect.stringContaining('no longer exists') });
    const done = apply([{ type: 'done', reportMarkdown: 'x', safe: true, revived: true }]);
    expect(ritualReducer(done, { type: 'gone' })).toBe(done);
  });

  it('records an error and a lost connection', () => {
    expect(apply([{ type: 'error', message: 'No package.json' }])).toMatchObject({ status: 'failed', phase: 'failed', error: 'No package.json' });
    expect(ritualReducer(apply([{ type: 'phase', phase: 'ritual' }]), { type: 'connection-lost' }).status).toBe('failed');
  });

  it('keeps at most MAX_LOG_LINES lines, newest last, and counts what it dropped (property)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: MAX_LOG_LINES + 200 }), (n) => {
        const s = apply(Array.from({ length: n }, (_, i): RitualEvent => ({ type: 'log', level: 'info', message: `m${i}` })));
        expect(s.logs.length).toBeLessThanOrEqual(MAX_LOG_LINES);
        expect(s.logs.length + s.trimmedLogs).toBe(n);
        if (n > 0) expect(s.logs.at(-1)?.message).toBe(`m${n - 1}`);
      }),
    );
  });

  it('applies any event sequence without throwing and never moves lastIndex backwards (property)', () => {
    const event: fc.Arbitrary<RitualEvent> = fc.oneof(
      fc.constantFrom('queued' as const, 'autopsy' as const, 'ritual' as const, 'verification' as const, 'report' as const).map((phase): RitualEvent => ({ type: 'phase', phase })),
      fc.string().map((message): RitualEvent => ({ type: 'log', level: 'info', message })),
      fc.integer({ min: 0, max: 100 }).map((t): RitualEvent => ({ type: 'score', when: t % 2 ? 'before' : 'after', value: score(t) })),
      fc.string().map((message): RitualEvent => ({ type: 'error', message })),
    );
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: 0, max: 30 }), event), { maxLength: 40 }), (steps) => {
        let s = initialState;
        for (const [index, e] of steps) {
          const next = ritualReducer(s, { type: 'event', index, event: e });
          expect(next.lastIndex).toBeGreaterThanOrEqual(s.lastIndex);
          s = next;
        }
      }),
    );
  });
});

describe('vesselMode', () => {
  const finished = (revived: boolean | null, total: number | null = 40): RitualState => ({
    ...initialState, status: 'done', phase: 'done', revived, after: total === null ? null : score(total),
  });

  it('rises when a finished ritual leaves every test passing, whatever the score is', () => {
    expect(vesselMode(finished(true, 69))).toBe('alive');
    expect(vesselMode(finished(true, null))).toBe('alive');
    expect(vesselMode(finished(false, 95))).toBe('dead');
    expect(vesselMode(finished(null, 95))).toBe('dead');
  });

  it('shows the repair under way and failures', () => {
    expect(vesselMode(initialState)).toBe('dead');
    expect(vesselMode({ ...initialState, status: 'running', phase: 'autopsy' })).toBe('dead');
    for (const phase of ['ritual', 'verification', 'report'] as const) {
      expect(vesselMode({ ...initialState, status: 'running', phase })).toBe('reviving');
    }
    expect(vesselMode({ ...initialState, status: 'failed' })).toBe('failed');
  });
});

describe('phaseSteps', () => {
  const states = (s: Partial<RitualState>) => phaseSteps({ ...initialState, ...s }).map((p) => p.state);

  it('marks earlier steps done and the current one active', () => {
    expect(states({ status: 'running', phase: 'queued' })).toEqual(['todo', 'todo', 'todo', 'todo']);
    expect(states({ status: 'running', phase: 'ritual' })).toEqual(['done', 'active', 'todo', 'todo']);
    expect(states({ status: 'running', phase: 'report' })).toEqual(['done', 'done', 'done', 'active']);
    expect(states({ status: 'done', phase: 'done' })).toEqual(['done', 'done', 'done', 'done']);
  });

  it('marks the step that failed', () => {
    expect(states({ status: 'failed', phase: 'failed' })).toEqual(['failed', 'todo', 'todo', 'todo']);
  });
});

describe('repoShort', () => {
  it('keeps only the repository name', () => {
    expect(repoShort('https://github.com/stevemao/left-pad')).toBe('left-pad');
    expect(repoShort('sample:dead-lib')).toBe('dead-lib');
    expect(repoShort('something else')).toBe('something else');
  });
});

describe('repoLabel', () => {
  it('shortens GitHub addresses and names the sample', () => {
    expect(repoLabel('https://github.com/stevemao/left-pad')).toBe('stevemao/left-pad');
    expect(repoLabel('sample:dead-lib')).toBe('dead-lib (bundled sample)');
    expect(repoLabel('something else')).toBe('something else');
  });
});
