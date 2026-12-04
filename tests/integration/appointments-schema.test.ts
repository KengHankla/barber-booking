import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { getPgError, PG_ERROR } from '@/server/db/errors';
import { services } from '@/server/db/schema';
import { runWithTenant } from '@/server/db/tenant';
import { connectApp, connectSystem, seedTenant, type SeededTenant } from './helpers';

const app = connectApp();
const system = connectSystem();
let sequence = 0;
const makeFixture = async () => {
  const suffix = `${Date.now()}-${sequence++}`;
  const tenant: SeededTenant = await seedTenant(system.db, `booking-${suffix}`);
  const [service] = await system.db
    .insert(services)
    .values({
      tenantId: tenant.tenantId,
      name: 'Cut',
      durationMinutes: 30,
      priceMinor: 50000,
      depositMinor: 0,
    })
    .returning({ id: services.id });
  return { ...tenant, serviceId: service!.id };
};

type Fixture = Awaited<ReturnType<typeof makeFixture>>;
const appointment = async (
  f: Fixture,
  options: {
    staffId?: string;
    status?: string;
    source?: string;
    email?: string | null;
    phone?: string | null;
    starts?: string;
    ends?: string;
  } = {},
) =>
  system.db.execute(sql`
  INSERT INTO appointments (
    tenant_id, service_id, staff_id, reference_code, starts_at, ends_at, status,
    hold_expires_at, service_name, duration_minutes, price_minor, deposit_minor,
    currency, customer_name, customer_email, customer_phone, source
  ) VALUES (
    ${f.tenantId}::uuid, ${f.serviceId}::uuid, ${options.staffId ?? f.linkedStaffId}::uuid,
    ${`REF${sequence++}`}, ${options.starts ?? '2035-01-01T10:00:00Z'}::timestamptz,
    ${options.ends ?? '2035-01-01T11:00:00Z'}::timestamptz, ${options.status ?? 'confirmed'},
    ${options.status === 'pending_payment' ? '2035-01-01T09:30:00Z' : null}::timestamptz,
    'Cut', 30, 50000, 0, 'THB', 'Customer', ${options.email === undefined ? 'user@example.test' : options.email},
    ${options.phone ?? null}, ${options.source ?? 'online'}
  )`);

afterAll(async () => Promise.all([app.close(), system.close()]));

describe('T3.1 appointment database constraints', () => {
  it('rejects partial overlaps with 23P01 and permits adjacent slots and a different provider', async () => {
    const f = await makeFixture();
    await appointment(f);
    const overlap = await appointment(f, {
      starts: '2035-01-01T10:30:00Z',
      ends: '2035-01-01T11:30:00Z',
    }).catch((e: unknown) => e);
    expect(getPgError(overlap)).toMatchObject({
      code: PG_ERROR.EXCLUSION_VIOLATION,
      constraint: 'appointments_no_overlap',
    });
    await appointment(f, { starts: '2035-01-01T11:00:00Z', ends: '2035-01-01T12:00:00Z' });
    await appointment(f, { staffId: f.unlinkedStaffId });
  });

  it.each(['pending_payment', 'confirmed'] as const)('%s occupies the range', async (status) => {
    const f = await makeFixture();
    await appointment(f, { status });
    const overlap = await appointment(f, {
      starts: '2035-01-01T10:15:00Z',
      ends: '2035-01-01T10:45:00Z',
    }).catch((e: unknown) => e);
    expect(getPgError(overlap)).toMatchObject({
      code: PG_ERROR.EXCLUSION_VIOLATION,
      constraint: 'appointments_no_overlap',
    });
  });

  it.each(['completed', 'no_show', 'cancelled', 'expired'] as const)(
    '%s releases the range',
    async (status) => {
      const f = await makeFixture();
      await appointment(f, { status });
      await appointment(f, { starts: '2035-01-01T10:15:00Z', ends: '2035-01-01T10:45:00Z' });
    },
  );

  it('allows a walk-in after a no-show and rejects restoring the no-show to confirmed when overlapping', async () => {
    const f = await makeFixture();
    await appointment(f);
    const row = await system.db.execute<{ id: string }>(sql`
      SELECT id FROM appointments WHERE tenant_id = ${f.tenantId}::uuid
      ORDER BY created_at DESC LIMIT 1
    `);
    const noShowId = row[0]!.id;
    await system.db.execute(
      sql`UPDATE appointments SET status = 'no_show' WHERE id = ${noShowId}::uuid`,
    );
    await appointment(f, { starts: '2035-01-01T10:10:00Z', ends: '2035-01-01T10:55:00Z' });
    const restore = await system.db
      .execute(
        sql`
      UPDATE appointments SET status = 'confirmed' WHERE id = ${noShowId}::uuid
    `,
      )
      .catch((e: unknown) => e);
    expect(getPgError(restore)).toMatchObject({
      code: PG_ERROR.EXCLUSION_VIOLATION,
      constraint: 'appointments_no_overlap',
    });
  });

  it('rejects cross-tenant staff and service references', async () => {
    const a = await makeFixture();
    const b = await makeFixture();
    const badStaff = await appointment({ ...a, linkedStaffId: b.linkedStaffId }).catch(
      (e: unknown) => e,
    );
    expect(getPgError(badStaff)).toMatchObject({
      code: PG_ERROR.FOREIGN_KEY_VIOLATION,
      constraint: 'appointments_staff_fk',
    });
    const badService = await appointment({ ...a, serviceId: b.serviceId }).catch((e: unknown) => e);
    expect(getPgError(badService)).toMatchObject({
      code: PG_ERROR.FOREIGN_KEY_VIOLATION,
      constraint: 'appointments_service_fk',
    });
  });

  it.each([
    ['online email', { email: null }, 'appointments_online_email_check'],
    ['manual phone', { source: 'manual', phone: null }, 'appointments_manual_phone_check'],
    [
      'manual pending hold',
      { source: 'manual', status: 'pending_payment', phone: '0812345678' },
      'appointments_manual_status_check',
    ],
  ])('rejects invalid %s data', async (_label, options, constraint) => {
    const f = await makeFixture();
    const error = await appointment(f, options).catch((e: unknown) => e);
    expect(getPgError(error)).toMatchObject({ code: PG_ERROR.CHECK_VIOLATION, constraint });
  });

  it('keeps status events append-only for app_rw and applies RLS to both tables', async () => {
    const f = await makeFixture();
    await appointment(f);
    const inserted = await system.db.execute<{ id: string }>(
      sql`SELECT id FROM appointments WHERE tenant_id = ${f.tenantId}::uuid ORDER BY created_at DESC LIMIT 1`,
    );
    const appointmentId = inserted[0]?.id;
    if (!appointmentId) throw new Error('Expected an appointment row for status event test');
    await system.db.execute(
      sql`INSERT INTO appointment_status_events (tenant_id, appointment_id, to_status, actor_type) VALUES (${f.tenantId}::uuid, ${appointmentId}::uuid, 'confirmed', 'system')`,
    );
    const update = await runWithTenant(app.db, { tenantId: f.tenantId }, (tx) =>
      tx.execute(
        sql`UPDATE appointment_status_events SET to_status = 'cancelled' WHERE appointment_id = ${appointmentId}::uuid`,
      ),
    ).catch((e: unknown) => e);
    expect(getPgError(update)?.code).toBe(PG_ERROR.INSUFFICIENT_PRIVILEGE);
    const remove = await runWithTenant(app.db, { tenantId: f.tenantId }, (tx) =>
      tx.execute(
        sql`DELETE FROM appointment_status_events WHERE appointment_id = ${appointmentId}::uuid`,
      ),
    ).catch((e: unknown) => e);
    expect(getPgError(remove)?.code).toBe(PG_ERROR.INSUFFICIENT_PRIVILEGE);
    const rls = await system.db.execute<{ relname: string; relforcerowsecurity: boolean }>(
      sql`SELECT relname, relforcerowsecurity FROM pg_class WHERE relname IN ('appointments', 'appointment_status_events') ORDER BY relname`,
    );
    expect(rls).toEqual([
      { relname: 'appointment_status_events', relforcerowsecurity: true },
      { relname: 'appointments', relforcerowsecurity: true },
    ]);
  });
});
