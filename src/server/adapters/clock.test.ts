import { describe, expect, it } from 'vitest';
import { ManualClock, systemClock } from './clock';

describe('systemClock', () => {
  it('returns the current time', () => {
    const before = Date.now();
    const now = systemClock.now().getTime();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });
});

describe('ManualClock', () => {
  it('stays fixed until advanced or set', () => {
    const clock = new ManualClock(new Date('2026-11-26T00:00:00Z'));
    expect(clock.now().toISOString()).toBe('2026-11-26T00:00:00.000Z');
    clock.advance({ minutes: 15, seconds: 1 });
    expect(clock.now().toISOString()).toBe('2026-11-26T00:15:01.000Z');
    clock.set(new Date('2027-01-01T00:00:00Z'));
    expect(clock.now().toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it('returns copies so callers cannot mutate the clock', () => {
    const clock = new ManualClock(new Date('2026-11-26T00:00:00Z'));
    clock.now().setUTCFullYear(1999);
    expect(clock.now().getUTCFullYear()).toBe(2026);
  });
});
