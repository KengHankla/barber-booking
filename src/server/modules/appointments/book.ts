import { randomInt } from 'node:crypto';
import { and, eq, gt, isNotNull, lte, lt } from 'drizzle-orm';
import { localDateOf } from '@/lib/time';
import { signLink } from '@/lib/links';
import { AppError, fromZodError } from '@/lib/errors';
import { systemClock, type Clock } from '@/server/adapters/clock';
import { getBookingPolicy } from '@/server/config/booking-policy';
import { mapDatabaseError, getPgError, PG_ERROR } from '@/server/db/errors';
import { appointmentStatusEvents, appointments, staff, tenants } from '@/server/db/schema';
import { withTenant, type TenantTx } from '@/server/db/tenant';
import { loadAvailabilityData } from '@/server/modules/availability/queries';
import { isSlotBookable } from '@/server/modules/availability/slots';
import { bookingErrors } from './errors';
import { bookAppointmentSchema, type BookAppointmentInput } from './schema';

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function createReferenceCode(): string {
  return Array.from({ length: 8 }, () => CROCKFORD[randomInt(CROCKFORD.length)]!).join('');
}

export interface BookAppointmentResult {
  referenceCode: string;
  startsAt: Date;
  endsAt: Date;
  staffName: string;
  manageLink: string;
}

async function resultFor(
  tx: TenantTx,
  row: typeof appointments.$inferSelect,
): Promise<BookAppointmentResult> {
  const [provider] = await tx
    .select({ displayName: staff.displayName })
    .from(staff)
    .where(eq(staff.id, row.staffId))
    .limit(1);
  if (!provider) throw bookingErrors.notFound();
  const token = signLink({ kind: 'appointment', id: row.id, version: row.linkVersion });
  return {
    referenceCode: row.referenceCode,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    staffName: provider.displayName,
    manageLink: `/b/${token}`,
  };
}

async function findIdempotent(tx: TenantTx, key: string): Promise<BookAppointmentResult | null> {
  const [existing] = await tx
    .select()
    .from(appointments)
    .where(eq(appointments.idempotencyKey, key))
    .limit(1);
  return existing ? resultFor(tx, existing) : null;
}

/** Public online booking. The exclusion constraint remains the final concurrency authority. */
export async function bookAppointment(
  tenantId: string,
  rawInput: BookAppointmentInput,
  options: { now?: Date; clock?: Clock } = {},
): Promise<BookAppointmentResult> {
  const parsed = bookAppointmentSchema.safeParse(rawInput);
  if (!parsed.success) throw fromZodError(parsed.error);
  const input = parsed.data;
  const current = options.now ?? (options.clock ?? systemClock).now();
  const startsAt = new Date(input.startsAt);
  const policy = await getBookingPolicy(tenantId);

  try {
    return await withTenant({ tenantId }, async (tx) => {
      const existing = await findIdempotent(tx, input.idempotencyKey);
      if (existing) return existing;

      const [tenant] = await tx
        .select({ timezone: tenants.timezone, currency: tenants.currency })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1);
      if (!tenant) throw bookingErrors.notFound();
      const date = localDateOf(startsAt, tenant.timezone);
      const data = await loadAvailabilityData(tx, input.serviceId, date, tenant.timezone, current);
      if (!data) throw bookingErrors.notFound();
      if (input.staffId !== 'any' && !data.staffList.some((entry) => entry.id === input.staffId))
        throw bookingErrors.notFound();

      const eligible =
        input.staffId === 'any'
          ? [...data.staffList].sort((a, b) => {
              const count = (id: string) => data.occupied.filter((a) => a.staffId === id).length;
              return (
                count(a.id) - count(b.id) || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id)
              );
            })
          : data.staffList.filter((entry) => entry.id === input.staffId);
      const valid = eligible.filter((entry) =>
        isSlotBookable({
          slot: { staffId: entry.id, startsAt },
          tenant: { timezone: tenant.timezone },
          policy,
          service: data.service,
          staffList: [{ id: entry.id }],
          hours: data.hours,
          breaks: data.breaks,
          timeOff: data.timeOff,
          occupied: data.occupied,
          now: current,
        }),
      );
      if (!valid.length) throw bookingErrors.unavailable();

      for (const candidate of valid) {
        const endsAt = new Date(startsAt.getTime() + data.service.durationMinutes * 60_000);
        const expired = await tx
          .update(appointments)
          .set({ status: 'expired', updatedAt: current })
          .where(
            and(
              eq(appointments.staffId, candidate.id),
              eq(appointments.status, 'pending_payment'),
              isNotNull(appointments.holdExpiresAt),
              lte(appointments.holdExpiresAt, current),
              lt(appointments.startsAt, endsAt),
              gt(appointments.endsAt, startsAt),
            ),
          )
          .returning({ id: appointments.id, tenantId: appointments.tenantId });
        if (expired.length)
          await tx.insert(appointmentStatusEvents).values(
            expired.map((row) => ({
              tenantId: row.tenantId,
              appointmentId: row.id,
              fromStatus: 'pending_payment' as const,
              toStatus: 'expired' as const,
              actorType: 'system' as const,
            })),
          );

        for (let refAttempt = 0; refAttempt < 4; refAttempt++) {
          try {
            const [created] = await tx.transaction(async (savepoint) => {
              const inserted = await savepoint
                .insert(appointments)
                .values({
                  tenantId,
                  serviceId: data.service.id,
                  staffId: candidate.id,
                  referenceCode: createReferenceCode(),
                  startsAt,
                  endsAt,
                  status: 'confirmed',
                  holdExpiresAt: null,
                  serviceName: data.service.name,
                  durationMinutes: data.service.durationMinutes,
                  priceMinor: data.service.priceMinor,
                  depositMinor: data.service.depositMinor,
                  currency: tenant.currency,
                  customerName: input.customerName,
                  customerEmail: input.customerEmail,
                  customerPhone: input.customerPhone || null,
                  customerTimezone: input.customerTimezone,
                  source: 'online',
                  idempotencyKey: input.idempotencyKey,
                })
                .returning();
              await savepoint.insert(appointmentStatusEvents).values({
                tenantId,
                appointmentId: inserted[0]!.id,
                fromStatus: null,
                toStatus: 'confirmed',
                actorType: 'customer',
              });
              return inserted;
            });
            return resultFor(tx, created!);
          } catch (error) {
            const pg = getPgError(error);
            if (
              pg?.code === PG_ERROR.UNIQUE_VIOLATION &&
              pg.constraint === 'appointments_tenant_idempotency_key'
            ) {
              const prior = await findIdempotent(tx, input.idempotencyKey);
              if (prior) return prior;
            }
            if (
              pg?.code === PG_ERROR.UNIQUE_VIOLATION &&
              pg.constraint === 'appointments_tenant_reference_code_key'
            )
              continue;
            if (mapDatabaseError(error)) {
              if (input.staffId !== 'any') throw mapDatabaseError(error)!;
              break;
            }
            throw error;
          }
        }
      }
      throw new AppError('SLOT_TAKEN');
    });
  } catch (error) {
    const mapped = mapDatabaseError(error);
    if (mapped) throw mapped;
    throw error;
  }
}
