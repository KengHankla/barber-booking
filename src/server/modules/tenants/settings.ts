import { eq } from 'drizzle-orm';
import { th } from '@/i18n/th';
import { AppError, fromZodError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { systemClock, type Clock } from '@/server/adapters/clock';
import { appointments, tenants } from '@/server/db/schema';
import { withTenant, type TenantTx } from '@/server/db/tenant';
import type { TenantContext } from '@/server/modules/_shared/context';
import { occupiesUpcomingSlot } from '@/server/modules/appointments/occupancy';
import { shopSettingsSchema } from './schema';

/**
 * Shop settings (US-09, T2.6): name and timezone. Booking time policy is NOT here; it is
 * system-wide config (src/server/config/booking-policy.ts, architecture.md 10.1).
 * Callers (tenantAction / requireTenantPermission) have already checked `settings.manage`.
 */

/**
 * "Does the shop have appointments that still occupy a slot at `now`?" (ADR-0004: changing
 * the zone re-interprets working hours, so it is blocked while bookings exist).
 * Runs inside the settings transaction, after the tenant row is locked for writes.
 */
export type UpcomingAppointmentsCheck = (tx: TenantTx, now: Date) => Promise<boolean>;

const checkUpcomingAppointments: UpcomingAppointmentsCheck = async (tx, now) => {
  const [row] = await tx
    .select({ id: appointments.id })
    .from(appointments)
    .where(occupiesUpcomingSlot(now))
    .limit(1);
  return row !== undefined;
};

export interface ShopSettingsDeps {
  clock?: Clock;
  hasUpcomingAppointments?: UpcomingAppointmentsCheck;
}

export interface ShopSettings {
  name: string;
  slug: string;
  timezone: string;
  /** True while future appointments exist: the UI disables the zone picker. */
  timezoneLocked: boolean;
}

const settingsColumns = { name: tenants.name, slug: tenants.slug, timezone: tenants.timezone };

export async function getShopSettings(
  ctx: TenantContext,
  {
    clock = systemClock,
    hasUpcomingAppointments = checkUpcomingAppointments,
  }: ShopSettingsDeps = {},
): Promise<ShopSettings> {
  return withTenant(ctx, async (tx) => {
    const [row] = await tx
      .select(settingsColumns)
      .from(tenants)
      .where(eq(tenants.id, ctx.tenantId))
      .limit(1);
    if (!row) throw new AppError('NOT_FOUND');
    return { ...row, timezoneLocked: await hasUpcomingAppointments(tx, clock.now()) };
  });
}

/**
 * Validates (422 on a bad zone or name), locks the tenant row, refuses a zone change while
 * future appointments exist (409 with `fields.timezone`) and saves. Unknown fields such as
 * `slug` are dropped by the schema; app_rw may update only name/timezone anyway.
 */
export async function updateShopSettings(
  ctx: TenantContext,
  raw: unknown,
  {
    clock = systemClock,
    hasUpcomingAppointments = checkUpcomingAppointments,
  }: ShopSettingsDeps = {},
): Promise<ShopSettings> {
  const parsed = shopSettingsSchema.safeParse(raw);
  if (!parsed.success) throw fromZodError(parsed.error);
  const input = parsed.data;

  const saved = await withTenant(ctx, async (tx) => {
    // Serialize with booking transactions before checking for appointments.
    const [current] = await tx
      .select({ timezone: tenants.timezone })
      .from(tenants)
      .where(eq(tenants.id, ctx.tenantId))
      .for('update');
    if (!current) throw new AppError('NOT_FOUND');

    const zoneChanged = current.timezone !== input.timezone;
    const timezoneLocked = await hasUpcomingAppointments(tx, clock.now());
    if (zoneChanged && timezoneLocked) {
      throw new AppError('CONFLICT', th.settings.errors.timezoneHasUpcoming, {
        fields: { timezone: th.settings.errors.timezoneHasUpcoming },
      });
    }

    const [row] = await tx
      .update(tenants)
      .set({ name: input.name, timezone: input.timezone })
      .where(eq(tenants.id, ctx.tenantId))
      .returning(settingsColumns);
    return { settings: { ...row!, timezoneLocked }, zoneChanged };
  });

  logger.info(
    { tenantId: ctx.tenantId, zoneChanged: saved.zoneChanged, event: 'tenant.settings.updated' },
    'shop settings updated',
  );
  return saved.settings;
}
