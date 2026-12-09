import { randomInt } from 'node:crypto';
import { and, eq, gt, isNotNull, lte, lt, sql } from 'drizzle-orm';
import { localDateOf } from '@/lib/time';
import { signLink } from '@/lib/links';
import { AppError, fromZodError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { systemClock, type Clock } from '@/server/adapters/clock';
import { getBookingPolicy } from '@/server/config/booking-policy';
import { mapDatabaseError, getPgError, PG_ERROR } from '@/server/db/errors';
import { appointmentStatusEvents, appointments, staff, tenants } from '@/server/db/schema';
import { withTenant, type TenantTx } from '@/server/db/tenant';
import { loadAvailabilityData } from '@/server/modules/availability/queries';
import { isSlotBookable } from '@/server/modules/availability/slots';
import { bookingErrors } from './errors';
import { bookAppointmentSchema, type BookAppointmentInput } from './schema';

/** Deadlock victims ask again this many times for the same provider before giving up (SLOT_TAKEN). */
const MAX_DEADLOCK_RETRIES = 3;

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function createReferenceCode(): string {
  return Array.from({ length: 8 }, () => CROCKFORD[randomInt(CROCKFORD.length)]!).join('');
}

export interface BookAppointmentResult {
  referenceCode: string;
  startsAt: Date;
  endsAt: Date;
  serviceName: string;
  staffName: string;
  manageLink: string;
}

async function resultFor(
  tx: TenantTx,
  row: Pick<
    typeof appointments.$inferSelect,
    'id' | 'staffId' | 'referenceCode' | 'startsAt' | 'endsAt' | 'linkVersion' | 'serviceName'
  >,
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
    serviceName: row.serviceName,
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
        .limit(1)
        // Coordinate with timezone and time-off changes while allowing concurrent bookings.
        .for('share');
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
      const bookable = (staffId: string, occupied: typeof data.occupied) =>
        isSlotBookable({
          slot: { staffId, startsAt },
          tenant: { timezone: tenant.timezone },
          policy,
          service: data.service,
          staffList: [{ id: staffId }],
          hours: data.hours,
          breaks: data.breaks,
          timeOff: data.timeOff,
          occupied,
          now: current,
        });
      // 1. Rules first, ignoring other bookings: a time nobody could ever book is a 422, not a race.
      if (!eligible.some((entry) => bookable(entry.id, []))) throw bookingErrors.outsideRules();
      // 2. Then who is still free: bookings that already committed make it SLOT_TAKEN (409).
      const valid = eligible.filter((entry) => bookable(entry.id, data.occupied));
      if (!valid.length) {
        // Under READ COMMITTED the availability query may see a concurrent replay's booking
        // even when the first key lookup ran before it committed.
        const prior = await findIdempotent(tx, input.idempotencyKey);
        if (prior) return prior;
        throw new AppError('SLOT_TAKEN');
      }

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

        let referenceCollisions = 0;
        let deadlocks = 0;
        for (;;) {
          try {
            const referenceCode = createReferenceCode();
            const created = await tx.transaction(async (savepoint) => {
              const insert = savepoint.insert(appointments).values({
                tenantId,
                serviceId: data.service.id,
                staffId: candidate.id,
                referenceCode,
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
              });
              // Drizzle supports column targets only. Name the exclusion constraint so the
              // database resolves overlaps while unique key/code violations remain distinguishable.
              const [row] = await savepoint.execute<{ id: string; link_version: number }>(sql`
                ${insert.getSQL()} ON CONFLICT ON CONSTRAINT appointments_no_overlap DO NOTHING
                RETURNING id, link_version
              `);
              if (!row) return null;
              await savepoint.insert(appointmentStatusEvents).values({
                tenantId,
                appointmentId: row.id,
                fromStatus: null,
                toStatus: 'confirmed',
                actorType: 'customer',
              });
              return { id: row.id, linkVersion: row.link_version };
            });
            if (created) {
              return resultFor(tx, {
                ...created,
                staffId: candidate.id,
                referenceCode,
                startsAt,
                endsAt,
                serviceName: data.service.name,
              });
            }
            const prior = await findIdempotent(tx, input.idempotencyKey);
            if (prior) return prior;
            if (input.staffId !== 'any') throw new AppError('SLOT_TAKEN');
            break;
          } catch (error) {
            const pg = getPgError(error);
            // A repeat of a request that is still in flight (double click, client retry) loses
            // the INSERT race against its own twin. Which constraint reports it first depends on
            // index order, and the exclusion constraint comes first: the twin would then be told
            // "slot taken" about its own booking. Once the twin has committed, the key finds it.
            if (
              (pg?.code === PG_ERROR.UNIQUE_VIOLATION &&
                pg.constraint === 'appointments_tenant_idempotency_key') ||
              pg?.code === PG_ERROR.EXCLUSION_VIOLATION ||
              pg?.code === PG_ERROR.DEADLOCK_DETECTED
            ) {
              const prior = await findIdempotent(tx, input.idempotencyKey);
              if (prior) return prior;
            }
            if (
              pg?.code === PG_ERROR.UNIQUE_VIOLATION &&
              pg.constraint === 'appointments_tenant_reference_code_key'
            ) {
              // 8 Crockford characters: a repeat is astronomically unlikely; never turn it into
              // "slot taken" or move on to another provider, just draw a new code.
              if (++referenceCollisions > 4) throw error;
              continue;
            }
            // Two overlapping INSERTs at the same moment can wait on each other's index entries
            // (exclusion constraints, unlike btree uniqueness, do not order them). PostgreSQL
            // aborts one side with 40P01. The savepoint is already rolled back, so asking again
            // waits for the winner to commit and then gets a definite answer: success or 23P01.
            if (pg?.code === PG_ERROR.DEADLOCK_DETECTED && ++deadlocks <= MAX_DEADLOCK_RETRIES) {
              logger.debug({ retry: deadlocks, pgCode: pg.code }, 'Retrying booking insert');
              continue;
            }
            const lost =
              mapDatabaseError(error) ??
              (pg?.code === PG_ERROR.DEADLOCK_DETECTED ? new AppError('SLOT_TAKEN') : undefined);
            if (lost) {
              if (input.staffId !== 'any') throw lost;
              break; // "anyone": try the next free provider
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
