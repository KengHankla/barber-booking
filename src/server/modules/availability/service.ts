import { addLocalDays, localDateOf } from '@/lib/time';
import { AppError } from '@/lib/errors';
import { systemClock, type Clock } from '@/server/adapters/clock';
import { getBookingPolicy } from '@/server/config/booking-policy';
import { withTenant } from '@/server/db/tenant';
import { consumeRateLimit } from '@/server/modules/auth/rate-limit';
import { findTenantBySlug } from '@/server/modules/tenants/lookup';
import { computeSlots } from './slots';
import type { Slot, StaffSlots } from './types';
import { loadAvailabilityData } from './queries';

export interface GetAvailabilityInput {
  slug: string;
  serviceId: string;
  staffId?: string;
  date: string;
  now?: Date;
  clock?: Clock;
}

export const consumeAvailabilityRateLimit = (ip: string) =>
  consumeRateLimit(`availability:${ip}`, { limit: 60, windowSeconds: 60 });

export function mergeAvailableSlots(
  entries: readonly StaffSlots[],
): Array<Omit<Slot, 'staffId'> & { availableStaffIds: string[] }> {
  const merged = new Map<string, Omit<Slot, 'staffId'> & { availableStaffIds: string[] }>();
  for (const entry of entries)
    for (const slot of entry.slots) {
      const key = `${slot.startsAt.toISOString()}|${slot.endsAt.toISOString()}`;
      const existing = merged.get(key);
      if (existing) existing.availableStaffIds.push(entry.staffId);
      else
        merged.set(key, {
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          availableStaffIds: [entry.staffId],
        });
    }
  return [...merged.values()].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

export async function findNextAvailableDate(
  date: string,
  today: string,
  maxAdvanceDays: number,
  hasSlots: (date: string) => boolean | Promise<boolean>,
): Promise<string | null> {
  const lastDate = addLocalDays(today, maxAdvanceDays);
  for (let offset = 1; offset <= 14; offset++) {
    const candidate = addLocalDays(date, offset);
    if (candidate > lastDate) break;
    if (await hasSlots(candidate)) return candidate;
  }
  return null;
}

export async function getAvailability({
  slug,
  serviceId,
  staffId,
  date,
  now,
  clock = systemClock,
}: GetAvailabilityInput) {
  const tenant = await findTenantBySlug(slug);
  if (!tenant) throw new AppError('NOT_FOUND');
  const current = now ?? clock.now();
  const policy = await getBookingPolicy(tenant.id);

  const forDate = async (targetDate: string) =>
    withTenant({ tenantId: tenant.id }, async (tx) => {
      const data = await loadAvailabilityData(tx, serviceId, targetDate, tenant.timezone, current);
      if (!data || (staffId && !data.staffList.some((s) => s.id === staffId)))
        throw new AppError('NOT_FOUND');
      const eligible = staffId ? data.staffList.filter((s) => s.id === staffId) : data.staffList;
      const perStaff = computeSlots({
        date: targetDate,
        tenant: { timezone: tenant.timezone },
        policy,
        service: data.service,
        staffList: eligible,
        hours: data.hours,
        breaks: data.breaks,
        timeOff: data.timeOff,
        occupied: data.occupied,
        now: current,
      });
      if (staffId)
        return perStaff.flatMap((entry) =>
          entry.slots.map(({ staffId: id, ...slot }) => ({ ...slot, staffId: id })),
        );

      return mergeAvailableSlots(perStaff);
    });

  const slots = await forDate(date);
  let nextAvailableDate: string | null = null;
  if (slots.length === 0) {
    nextAvailableDate = await findNextAvailableDate(
      date,
      localDateOf(current, tenant.timezone),
      policy.maxAdvanceDays,
      async (candidate) => (await forDate(candidate)).length > 0,
    );
  }
  return { tenantTimezone: tenant.timezone, date, slots, nextAvailableDate };
}
