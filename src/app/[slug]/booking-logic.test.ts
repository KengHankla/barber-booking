import { describe, expect, it } from 'vitest';
import {
  createDateStrip,
  createDateStripFromLocalDate,
  formatSlotLabel,
  readBookingParams,
  resolveBookingParams,
  writeBookingParams,
} from './booking-logic';

describe('public booking helpers', () => {
  it('builds a 14-day strip in the shop timezone across local midnight', () => {
    const strip = createDateStrip(new Date('2026-12-01T16:30:00.000Z'), 'Asia/Bangkok');
    expect(strip).toHaveLength(14);
    expect(strip[0]?.date).toBe('2026-12-01');
    expect(strip[13]?.date).toBe('2026-12-14');
  });

  it('formats a slot using the shop timezone and Buddhist calendar boundary', () => {
    expect(formatSlotLabel('2026-12-01T02:00:00.000Z', 'Asia/Bangkok')).toBe('09:00');
  });

  it('starts at the supplied shop-local date in high-offset zones', () => {
    const strip = createDateStripFromLocalDate('2026-12-01');
    expect(strip[0]?.date).toBe('2026-12-01');
    expect(strip).toHaveLength(14);
  });

  it('reads and writes shareable selection params while preserving unrelated params', () => {
    const existing = new URLSearchParams('ref=campaign&service=old&staff=worker');
    const updated = writeBookingParams(existing, {
      serviceId: 'new',
      staffId: '',
      date: '2026-12-01',
    });
    expect(readBookingParams(updated)).toEqual({
      serviceId: 'new',
      staffId: '',
      date: '2026-12-01',
    });
    expect(updated.get('ref')).toBe('campaign');
  });

  it('accepts only selections belonging to this shop and real, non-past dates', () => {
    const services = [{ id: 'service-a' }];
    const staff = [{ id: 'staff-a', serviceIds: ['service-a'] }];
    const today = '2026-12-01';
    expect(
      resolveBookingParams(
        new URLSearchParams('service=service-a&staff=staff-a&date=2026-12-02'),
        services,
        staff,
        today,
      ),
    ).toEqual({ serviceId: 'service-a', staffId: 'staff-a', date: '2026-12-02' });
    expect(
      resolveBookingParams(
        new URLSearchParams('service=foreign&date=2026-12-02'),
        services,
        staff,
        today,
      ),
    ).toEqual({ serviceId: '', staffId: '', date: '' });
    expect(
      resolveBookingParams(
        new URLSearchParams('service=service-a&staff=other-shop&date=2026-12-02'),
        services,
        staff,
        today,
      ),
    ).toEqual({ serviceId: 'service-a', staffId: '', date: '' });
    expect(
      resolveBookingParams(
        new URLSearchParams('service=service-a&date=2026-02-30'),
        services,
        staff,
        today,
      ),
    ).toEqual({ serviceId: 'service-a', staffId: '', date: '' });
  });
});
