import { describe, expect, it } from 'vitest';
import { isValidZone, listTimeZones } from './time';

describe('isValidZone', () => {
  it.each(['Asia/Bangkok', 'Pacific/Auckland', 'America/New_York', 'Asia/Kolkata'])(
    'accepts %s',
    (zone) => {
      expect(isValidZone(zone)).toBe(true);
    },
  );

  it.each(['', 'Mars/Olympus', '+07:00', 'asia/bangkok', 'Bangkok'])('rejects %j', (zone) => {
    expect(isValidZone(zone)).toBe(false);
  });
});

describe('listTimeZones', () => {
  it('lists IANA zones from Intl, including Asia/Bangkok', () => {
    const zones = listTimeZones();
    expect(zones).toContain('Asia/Bangkok');
    expect(zones.length).toBeGreaterThan(300);
  });

  it('shows current IANA names instead of the legacy ids some ICU builds list', () => {
    const zones = listTimeZones();
    expect(zones).toContain('Asia/Kolkata');
    expect(zones).not.toContain('Asia/Calcutta');
    expect(zones).toContain('Asia/Ho_Chi_Minh');
    expect(zones.every(isValidZone)).toBe(true);
  });
});
