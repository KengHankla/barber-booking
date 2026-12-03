import { describe, expect, it } from 'vitest';
import { findNextAvailableDate, mergeAvailableSlots } from './service';

describe('availability aggregation', () => {
  it('merges coincident slots and retains candidate staff internally', () => {
    const startsAt = new Date('2026-12-01T03:00:00.000Z');
    const endsAt = new Date('2026-12-01T03:30:00.000Z');
    expect(
      mergeAvailableSlots([
        { staffId: 'a', slots: [{ staffId: 'a', startsAt, endsAt }] },
        { staffId: 'b', slots: [{ staffId: 'b', startsAt, endsAt }] },
      ]),
    ).toEqual([{ startsAt, endsAt, availableStaffIds: ['a', 'b'] }]);
  });

  it('searches at most 14 days and respects maxAdvanceDays', async () => {
    const found = await findNextAvailableDate(
      '2026-12-01',
      '2026-12-01',
      14,
      (date) => date === '2026-12-15',
    );
    expect(found).toBe('2026-12-15');
    expect(
      await findNextAvailableDate('2026-12-01', '2026-12-01', 13, (date) => date === '2026-12-15'),
    ).toBeNull();
    expect(await findNextAvailableDate('2026-12-01', '2026-12-01', 1, () => false)).toBeNull();
    expect(await findNextAvailableDate('2026-12-01', '2026-12-01', 60, () => false)).toBeNull();
  });
});
