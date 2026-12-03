import { describe, expect, it } from 'vitest';
import { localDateOf, localMinuteOf, wallToUtc } from '@/lib/time';
import type { BookingPolicy } from '@/server/config/booking-policy';
import { computeSlots, isSlotBookable } from './slots';
import type { ComputeSlotsInput, OccupiedInterval, Slot, TimeOffRange, WeeklyRange } from './types';

/**
 * Slot engine (T2.8, ADR-0004). Pure: every input is a parameter, so each edge case of
 * mvp-scope M2 is one table row here. Times in names are shop-local unless marked Z.
 */

const BKK = 'Asia/Bangkok';
const NY = 'America/New_York';
const AKL = 'Pacific/Auckland';
const KOL = 'Asia/Kolkata';

const POLICY: BookingPolicy = {
  holdMinutes: 10,
  reminderHoursBefore: 24,
  cancelDeadlineHours: 24,
  minNoticeMinutes: 0,
  maxAdvanceDays: 60,
  slotStepMinutes: 30,
};

const h = (hours: number, minutes = 0) => hours * 60 + minutes;
const shift = (staffId: string, weekday: number, start: number, end: number): WeeklyRange => ({
  staffId,
  weekday,
  startMinute: start,
  endMinute: end,
});

/** 2026-12-01 is a Tuesday (ISO weekday 2). */
const TUE = '2026-12-01';

function input(overrides: Partial<ComputeSlotsInput> = {}): ComputeSlotsInput {
  return {
    date: TUE,
    tenant: { timezone: BKK },
    policy: POLICY,
    service: { durationMinutes: 30 },
    staffList: [{ id: 's1' }],
    hours: [shift('s1', 2, h(9), h(12))],
    breaks: [],
    timeOff: [],
    occupied: [],
    now: new Date('2026-11-20T00:00:00Z'),
    ...overrides,
  };
}

/** Local HH:mm of each slot of one staff (via lib/time, never Intl directly). */
function local(slots: Slot[], zone: string): string[] {
  return slots.map((s) => {
    const m = localMinuteOf(s.startsAt, zone);
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  });
}

function slotsOf(result: ReturnType<typeof computeSlots>, staffId = 's1'): Slot[] {
  const entry = result.find((r) => r.staffId === staffId);
  if (!entry) throw new Error(`no entry for ${staffId}`);
  return entry.slots;
}

const iso = (slots: Slot[]) => slots.map((s) => [s.startsAt.toISOString(), s.endsAt.toISOString()]);

const appt = (
  staffId: string,
  start: string,
  end: string,
  status: OccupiedInterval['status'] = 'confirmed',
  holdExpiresAt: Date | null = null,
): OccupiedInterval => ({
  staffId,
  startsAt: new Date(start),
  endsAt: new Date(end),
  status,
  holdExpiresAt,
});

describe('computeSlots: working hours and step grid', () => {
  it('offers step-aligned starts whose service ends inside the shift (UTC instants)', () => {
    const slots = slotsOf(computeSlots(input({ service: { durationMinutes: 60 } })));
    expect(local(slots, BKK)).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00']);
    expect(slots[0]).toEqual({
      staffId: 's1',
      startsAt: new Date('2026-12-01T02:00:00Z'),
      endsAt: new Date('2026-12-01T03:00:00Z'),
    });
  });

  it('no working hours that weekday = no slots (staff still listed)', () => {
    const result = computeSlots(input({ hours: [shift('s1', 3, h(9), h(12))] }));
    expect(result).toEqual([{ staffId: 's1', slots: [] }]);
  });

  it('no working hours at all = no slots', () => {
    expect(computeSlots(input({ hours: [] }))).toEqual([{ staffId: 's1', slots: [] }]);
  });

  it('ignores shifts of other providers', () => {
    const result = computeSlots(input({ hours: [shift('s2', 2, h(9), h(12))] }));
    expect(slotsOf(result)).toEqual([]);
  });

  it('counts the step from local 00:00, not from the shift start', () => {
    const slots = slotsOf(computeSlots(input({ hours: [shift('s1', 2, h(9, 15), h(10, 45))] })));
    expect(local(slots, BKK)).toEqual(['09:30', '10:00']);
  });

  it.each([
    [60, ['09:00', '10:00', '11:00']],
    [20, ['09:00', '09:20', '09:40', '10:00', '10:20', '10:40', '11:00', '11:20']],
  ])('uses policy.slotStepMinutes = %i', (slotStepMinutes, expected) => {
    const slots = slotsOf(computeSlots(input({ policy: { ...POLICY, slotStepMinutes } })));
    expect(local(slots, BKK)).toEqual(expected);
  });

  it('split shifts: each part on its own; a slot may not straddle two shifts', () => {
    const slots = slotsOf(
      computeSlots(
        input({
          service: { durationMinutes: 60 },
          hours: [shift('s1', 2, h(13), h(14, 30)), shift('s1', 2, h(9), h(10, 30))],
        }),
      ),
    );
    expect(local(slots, BKK)).toEqual(['09:00', '09:30', '13:00', '13:30']);
  });

  it('overlapping shift rows (bad data) do not produce duplicate slots', () => {
    const slots = slotsOf(
      computeSlots(
        input({ hours: [shift('s1', 2, h(9), h(10)), shift('s1', 2, h(9, 30), h(10))] }),
      ),
    );
    expect(local(slots, BKK)).toEqual(['09:00', '09:30']);
  });

  it('service longer than the shift = no slots', () => {
    const slots = slotsOf(computeSlots(input({ service: { durationMinutes: 240 } })));
    expect(slots).toEqual([]);
  });

  it.each([0, -30, 1.5, Number.NaN])('rejects service duration %s', (durationMinutes) => {
    expect(() => computeSlots(input({ service: { durationMinutes } }))).toThrow(RangeError);
  });

  it('rejects an invalid date or zone (bad input reaches the engine only through a bug)', () => {
    expect(() => computeSlots(input({ date: '2026-02-30' }))).toThrow(RangeError);
    expect(() => computeSlots(input({ tenant: { timezone: 'Mars/Olympus' } }))).toThrow(RangeError);
  });
});

describe('computeSlots: breaks', () => {
  const day = input({
    service: { durationMinutes: 60 },
    hours: [shift('s1', 2, h(9), h(17))],
    breaks: [shift('s1', 2, h(12), h(13))],
  });

  it('removes slots overlapping a break; touching the break is fine ([) ranges)', () => {
    const slots = local(slotsOf(computeSlots(day)), BKK);
    expect(slots).toContain('11:00'); // 11:00-12:00 ends as the break starts
    expect(slots).not.toContain('11:30');
    expect(slots).not.toContain('12:00');
    expect(slots).not.toContain('12:30');
    expect(slots).toContain('13:00');
  });

  it('a service longer than the gap before a break does not fit there', () => {
    const slots = local(
      slotsOf(
        computeSlots(
          input({
            service: { durationMinutes: 90 },
            hours: [shift('s1', 2, h(9), h(12))],
            breaks: [shift('s1', 2, h(10), h(10, 30))],
          }),
        ),
      ),
      BKK,
    );
    // Free 09:00-10:00 (60 min) and 10:30-12:00 (90 min): only 10:30 fits.
    expect(slots).toEqual(['10:30']);
  });

  it('breaks of another weekday or provider do not apply', () => {
    const slots = slotsOf(
      computeSlots({
        ...day,
        breaks: [shift('s1', 3, h(12), h(13)), shift('s2', 2, h(12), h(13))],
      }),
    );
    expect(local(slots, BKK)).toContain('12:00');
  });
});

describe('computeSlots: time off (shop-local dates, inclusive)', () => {
  const two = (timeOff: TimeOffRange[]) =>
    computeSlots(
      input({
        staffList: [{ id: 's1' }, { id: 's2' }],
        hours: [shift('s1', 2, h(9), h(10)), shift('s2', 2, h(9), h(10))],
        timeOff,
      }),
    );

  it('whole shop closed (staffId null) = no slots for anyone', () => {
    const result = two([{ staffId: null, startDate: TUE, endDate: TUE }]);
    expect(result).toEqual([
      { staffId: 's1', slots: [] },
      { staffId: 's2', slots: [] },
    ]);
  });

  it('one provider on leave: only that provider loses slots (range covers the date)', () => {
    const result = two([{ staffId: 's1', startDate: '2026-11-30', endDate: '2026-12-02' }]);
    expect(slotsOf(result, 's1')).toEqual([]);
    expect(slotsOf(result, 's2')).toHaveLength(2);
  });

  it.each([
    ['ends the day before', '2026-11-25', '2026-11-30'],
    ['starts the day after', '2026-12-02', '2026-12-05'],
  ])('time off that %s has no effect', (_label, startDate, endDate) => {
    const result = two([{ staffId: null, startDate, endDate }]);
    expect(slotsOf(result, 's1')).toHaveLength(2);
  });

  it('inclusive on both ends', () => {
    expect(slotsOf(two([{ staffId: 's1', startDate: TUE, endDate: '2026-12-09' }]))).toEqual([]);
    expect(slotsOf(two([{ staffId: 's1', startDate: '2026-11-01', endDate: TUE }]))).toEqual([]);
  });
});

describe('computeSlots: occupied appointments and holds', () => {
  const now = new Date('2026-11-20T00:00:00Z');
  const run = (occupied: OccupiedInterval[]) =>
    local(
      slotsOf(computeSlots(input({ hours: [shift('s1', 2, h(10), h(11, 30))], occupied }))),
      BKK,
    );

  it('a partially overlapping appointment blocks every slot it touches', () => {
    // 10:15-10:45 local
    expect(run([appt('s1', '2026-12-01T03:15:00Z', '2026-12-01T03:45:00Z')])).toEqual(['11:00']);
  });

  it('appointments back to back with a slot do not block it', () => {
    // 10:30-11:00 local
    expect(run([appt('s1', '2026-12-01T03:30:00Z', '2026-12-01T04:00:00Z')])).toEqual([
      '10:00',
      '11:00',
    ]);
  });

  it("another provider's appointment does not block", () => {
    expect(run([appt('s2', '2026-12-01T03:00:00Z', '2026-12-01T04:30:00Z')])).toEqual([
      '10:00',
      '10:30',
      '11:00',
    ]);
  });

  it.each(['cancelled', 'expired', 'completed', 'no_show'] as const)(
    '%s appointments do not occupy (schema.md section 4)',
    (status) => {
      expect(
        run([appt('s1', '2026-12-01T03:00:00Z', '2026-12-01T04:30:00Z', status)]),
      ).toHaveLength(3);
    },
  );

  it('an unexpired hold occupies the slot', () => {
    const hold = appt(
      's1',
      '2026-12-01T03:00:00Z',
      '2026-12-01T03:30:00Z',
      'pending_payment',
      new Date(now.getTime() + 60_000),
    );
    expect(run([hold])).toEqual(['10:30', '11:00']);
  });

  it('an expired hold (hold_expires_at <= now) is free, even before the sweep job runs', () => {
    const hold = appt('s1', '2026-12-01T03:00:00Z', '2026-12-01T03:30:00Z', 'pending_payment', now);
    expect(run([hold])).toEqual(['10:00', '10:30', '11:00']);
  });

  it('a hold without an expiry (should not exist) occupies: fail safe', () => {
    const hold = appt('s1', '2026-12-01T03:00:00Z', '2026-12-01T03:30:00Z', 'pending_payment');
    expect(run([hold])).toEqual(['10:30', '11:00']);
  });
});

describe('computeSlots: booking window (policy.minNoticeMinutes / maxAdvanceDays)', () => {
  const nineAm = new Date('2026-12-01T02:00:00Z'); // 09:00 Bangkok

  it('min notice: a slot exactly at now + notice is bookable, one step earlier is not', () => {
    const slots = slotsOf(
      computeSlots(
        input({
          now: nineAm,
          policy: { ...POLICY, minNoticeMinutes: 90 },
          hours: [shift('s1', 2, h(9), h(12))],
        }),
      ),
    );
    expect(local(slots, BKK)).toEqual(['10:30', '11:00', '11:30']);
  });

  it('with zero notice, slots that already started are gone', () => {
    const slots = slotsOf(computeSlots(input({ now: new Date('2026-12-01T02:10:00Z') })));
    expect(local(slots, BKK)[0]).toBe('09:30');
  });

  it('a past date has no slots', () => {
    expect(slotsOf(computeSlots(input({ now: new Date('2026-12-05T00:00:00Z') })))).toEqual([]);
  });

  it('max advance: today + maxAdvanceDays (shop-local) is the last bookable date', () => {
    const policy = { ...POLICY, maxAdvanceDays: 30 };
    const hours = [shift('s1', 4, h(9), h(10)), shift('s1', 5, h(9), h(10))];
    // 2026-11-30T17:30Z is already 2026-12-01 00:30 in Bangkok: "today" is the shop's date.
    const now = new Date('2026-11-30T17:30:00Z');
    const lastDay = slotsOf(computeSlots(input({ date: '2026-12-31', policy, hours, now })));
    const tooFar = slotsOf(computeSlots(input({ date: '2027-01-01', policy, hours, now })));
    expect(lastDay).toHaveLength(2);
    expect(tooFar).toEqual([]);
  });
});

describe('computeSlots: midnight and zones (ADR-0004)', () => {
  it('a shift ending at 24:00 offers a slot ending exactly at local midnight', () => {
    const slots = slotsOf(
      computeSlots(
        input({ service: { durationMinutes: 45 }, hours: [shift('s1', 2, h(22), 1440)] }),
      ),
    );
    expect(local(slots, BKK)).toEqual(['22:00', '22:30', '23:00']);
    const thirty = slotsOf(computeSlots(input({ hours: [shift('s1', 2, h(23), 1440)] })));
    expect(iso(thirty).at(-1)).toEqual(['2026-12-01T16:30:00.000Z', '2026-12-01T17:00:00.000Z']);
  });

  it('a slot may cross midnight UTC (New York evening)', () => {
    const slots = slotsOf(
      computeSlots(
        input({
          tenant: { timezone: NY },
          service: { durationMinutes: 60 },
          hours: [shift('s1', 2, h(18), h(20))],
        }),
      ),
    );
    expect(iso(slots)).toEqual([
      ['2026-12-01T23:00:00.000Z', '2026-12-02T00:00:00.000Z'],
      ['2026-12-01T23:30:00.000Z', '2026-12-02T00:30:00.000Z'],
      ['2026-12-02T00:00:00.000Z', '2026-12-02T01:00:00.000Z'],
    ]);
  });

  it('half-hour offset zone (Kolkata) keeps the local grid', () => {
    const slots = slotsOf(
      computeSlots(input({ tenant: { timezone: KOL }, hours: [shift('s1', 2, h(9), h(10))] })),
    );
    expect(iso(slots).map(([s]) => s)).toEqual([
      '2026-12-01T03:30:00.000Z',
      '2026-12-01T04:00:00.000Z',
    ]);
  });

  it('the date is the shop-local date: an Auckland morning is the previous UTC day', () => {
    const slots = slotsOf(
      computeSlots(input({ tenant: { timezone: AKL }, hours: [shift('s1', 2, h(9), h(10))] })),
    );
    expect(slots[0]!.startsAt.toISOString()).toBe('2026-11-30T20:00:00.000Z');
    // A customer in New York sees that slot on their 30 Nov; the API returns the same instant.
    expect(localDateOf(slots[0]!.startsAt, NY)).toBe('2026-11-30');
    expect(localDateOf(slots[0]!.startsAt, AKL)).toBe(TUE);
  });

  describe('DST days', () => {
    const sunday = (date: string, zone: string, hours: WeeklyRange[], durationMinutes = 30) =>
      slotsOf(
        computeSlots(
          input({
            date,
            tenant: { timezone: zone },
            service: { durationMinutes },
            hours,
            now: new Date('2026-01-01T00:00:00Z'),
            policy: { ...POLICY, maxAdvanceDays: 365 },
          }),
        ),
      );

    it('23-hour day (New York spring forward): 46 half-hour slots, no 02:xx', () => {
      const slots = sunday('2026-03-08', NY, [shift('s1', 7, 0, 1440)]);
      expect(slots).toHaveLength(46);
      const times = local(slots, NY);
      expect(times).not.toContain('02:00');
      expect(times).not.toContain('02:30');
      expect(iso(slots).slice(3, 5)).toEqual([
        ['2026-03-08T06:30:00.000Z', '2026-03-08T07:00:00.000Z'], // 01:30 EST
        ['2026-03-08T07:00:00.000Z', '2026-03-08T07:30:00.000Z'], // 03:00 EDT
      ]);
    });

    it('25-hour day (New York fall back): 50 slots, 01:00 and 01:30 twice', () => {
      const slots = sunday('2026-11-01', NY, [shift('s1', 7, 0, 1440)]);
      expect(slots).toHaveLength(50);
      expect(local(slots, NY).filter((t) => t === '01:30')).toHaveLength(2);
      expect(slots.at(-1)!.endsAt).toEqual(wallToUtc('2026-11-02', 0, NY));
    });

    it('09:00 opening stays 09:00 local on both sides of the change', () => {
      const spring = sunday('2026-03-08', NY, [shift('s1', 7, h(9), h(10))]);
      const fall = sunday('2026-11-01', NY, [shift('s1', 7, h(9), h(10))]);
      expect(spring[0]!.startsAt.toISOString()).toBe('2026-03-08T13:00:00.000Z'); // EDT -4
      expect(fall[0]!.startsAt.toISOString()).toBe('2026-11-01T14:00:00.000Z'); // EST -5
    });

    it('a service spanning the spring-forward gap lasts its real duration', () => {
      const slots = sunday('2026-03-08', NY, [shift('s1', 7, h(1), h(4))], 60);
      // 01:30 EST + 60 real minutes = 03:30 EDT, still inside the 01:00-04:00 shift
      expect(iso(slots)).toContainEqual(['2026-03-08T06:30:00.000Z', '2026-03-08T07:30:00.000Z']);
      // Shift is 2 real hours long: 01:00, 01:30, 03:00 starts fit a 60-minute service.
      expect(local(slots, NY)).toEqual(['01:00', '01:30', '03:00']);
    });

    it('Auckland spring forward (2026-09-27) is a 23-hour day too', () => {
      const slots = sunday('2026-09-27', AKL, [shift('s1', 7, 0, 1440)]);
      expect(slots).toHaveLength(46);
    });
  });
});

describe('computeSlots: providers and filters', () => {
  const twoStaff = input({
    staffList: [{ id: 's2' }, { id: 's1' }],
    hours: [shift('s1', 2, h(9), h(10)), shift('s2', 2, h(11), h(12))],
  });

  it('returns one entry per provider in staffList order, slots sorted by time', () => {
    const result = computeSlots(twoStaff);
    expect(result.map((r) => r.staffId)).toEqual(['s2', 's1']);
    expect(local(slotsOf(result, 's2'), BKK)).toEqual(['11:00', '11:30']);
  });

  it('filters.staffId limits the result to that provider', () => {
    const result = computeSlots({ ...twoStaff, filters: { staffId: 's1' } });
    expect(result.map((r) => r.staffId)).toEqual(['s1']);
  });

  it('filters.staffId of a provider not in staffList (inactive / not doing the service) = []', () => {
    expect(computeSlots({ ...twoStaff, filters: { staffId: 'nope' } })).toEqual([]);
  });
});

describe('isSlotBookable (same engine at booking time)', () => {
  const base = input({ service: { durationMinutes: 60 } });
  const at = (iso: string, staffId = 's1') => ({ staffId, startsAt: new Date(iso) });

  it('true for a slot the engine offers', () => {
    expect(isSlotBookable({ ...base, slot: at('2026-12-01T02:30:00Z') })).toBe(true);
  });

  it('false off the step grid', () => {
    expect(isSlotBookable({ ...base, slot: at('2026-12-01T02:10:00Z') })).toBe(false);
  });

  it('false when the service would run past the shift end', () => {
    expect(isSlotBookable({ ...base, slot: at('2026-12-01T04:30:00Z') })).toBe(false);
  });

  it('false when taken, outside hours, for an unknown provider, or too soon', () => {
    const taken = appt('s1', '2026-12-01T02:30:00Z', '2026-12-01T03:30:00Z');
    expect(isSlotBookable({ ...base, occupied: [taken], slot: at('2026-12-01T02:30:00Z') })).toBe(
      false,
    );
    expect(isSlotBookable({ ...base, slot: at('2026-12-01T08:00:00Z') })).toBe(false);
    expect(isSlotBookable({ ...base, slot: at('2026-12-01T02:30:00Z', 's9') })).toBe(false);
    expect(
      isSlotBookable({
        ...base,
        now: new Date('2026-12-01T02:00:00Z'),
        policy: { ...POLICY, minNoticeMinutes: 60 },
        slot: at('2026-12-01T02:30:00Z'),
      }),
    ).toBe(false);
  });

  it('uses the shop-local date of the start (Bangkok 06:30 is 23:30Z the day before)', () => {
    const early = input({ hours: [shift('s1', 2, h(6), h(8))] });
    expect(isSlotBookable({ ...early, slot: at('2026-11-30T23:30:00Z') })).toBe(true);
  });
});
