import { describe, expect, it } from 'vitest';
import { availabilityQuerySchema } from './schema';

describe('availabilityQuerySchema', () => {
  const valid = { serviceId: '9c857f69-ea17-4b94-a788-5a8a8b3d828f', date: '2026-12-01' };

  it('accepts a valid local date and optional staff UUID', () => {
    expect(availabilityQuerySchema.safeParse(valid).success).toBe(true);
    expect(
      availabilityQuerySchema.safeParse({
        ...valid,
        staffId: 'b1dfd663-395e-43df-a457-104081d7b5a7',
      }).success,
    ).toBe(true);
  });

  it.each(['2026-2-01', '2026-02-29', 'not-a-date'])('rejects invalid date %s', (date) => {
    expect(availabilityQuerySchema.safeParse({ ...valid, date }).success).toBe(false);
  });

  it('rejects malformed service and staff UUIDs', () => {
    expect(availabilityQuerySchema.safeParse({ ...valid, serviceId: 'abc' }).success).toBe(false);
    expect(availabilityQuerySchema.safeParse({ ...valid, staffId: 'abc' }).success).toBe(false);
  });
});
