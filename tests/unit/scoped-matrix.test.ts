import { describe, expect, it } from 'vitest';
import {
  checkAppointmentListScoped,
  checkAppointmentScoped,
  checkStaffScopedInput,
  missingFixtures,
  type MatrixAction,
  type ScopedWorld,
} from '../helpers/matrix';

/**
 * The three scoped checks of T1.12 have no real endpoint to run against until M3/M4, so they are
 * proven here on fake actions: a correct action yields no violation, a leaky one is reported.
 */

const OWN_STAFF = 'staff-a';
const OTHER_STAFF = ['staff-b', 'no-login-provider'];
const APPOINTMENTS: Record<string, string> = {
  'appt-a': 'staff-a',
  'appt-b': 'staff-b',
  'appt-x': 'no-login-provider',
};

const world: ScopedWorld = {
  tenantSlug: 'shop-a',
  staffA: { staffId: OWN_STAFF },
  otherStaffIds: OTHER_STAFF,
  foreignAppointmentIds: ['appt-b', 'appt-x'],
  runAsStaffA: (fn) => fn(),
};

const action = (
  name: string,
  invoke: MatrixAction['invoke'],
  flags: Partial<MatrixAction> = {},
): MatrixAction => ({
  name,
  permission: 'appointments.view',
  appointmentScoped: false,
  appointmentListScoped: false,
  staffScopedInput: false,
  invoke,
  ...flags,
});

const ok = <T>(data: T) => ({ ok: true as const, data });
const fail = (status: number) => ({
  ok: false as const,
  status,
  error: { code: 'NOT_FOUND' as const, message: 'x' },
});

describe('checkAppointmentScoped', () => {
  const fixture = { appointmentInput: (id: string) => ({ id }) };

  it('passes when another staff member’s appointment answers 404', async () => {
    const good = action('appointments.get', async (_slug, input) => {
      const id = (input as { id: string }).id;
      return APPOINTMENTS[id] === OWN_STAFF ? ok(id) : fail(404);
    });
    expect(await checkAppointmentScoped(good, fixture, world)).toEqual([]);
  });

  it('reports an action that returns other staff’s appointments', async () => {
    const leaky = action('appointments.get', async (_slug, input) =>
      ok((input as { id: string }).id),
    );
    expect(await checkAppointmentScoped(leaky, fixture, world)).toEqual([
      'appointments.get: staff A opening appointment appt-b got 200, expected 404',
      'appointments.get: staff A opening appointment appt-x got 200, expected 404',
    ]);
  });
});

describe('checkAppointmentListScoped', () => {
  const fixture = {
    listInput: () => ({}),
    staffIdsOf: (data: unknown) => (data as { staffId: string }[]).map((r) => r.staffId),
  };

  it('passes when the list holds only staff A’s appointments', async () => {
    const good = action('appointments.list', async () => ok([{ staffId: OWN_STAFF }]));
    expect(await checkAppointmentListScoped(good, fixture, world)).toEqual([]);
  });

  it('reports rows of other providers (including ones without a login)', async () => {
    const leaky = action('appointments.list', async () =>
      ok([{ staffId: OWN_STAFF }, { staffId: 'no-login-provider' }]),
    );
    expect(await checkAppointmentListScoped(leaky, fixture, world)).toEqual([
      'appointments.list: staff A saw appointments of no-login-provider',
    ]);
  });

  it('reports a failed call instead of silently passing', async () => {
    const broken = action('appointments.list', async () => fail(500));
    expect(await checkAppointmentListScoped(broken, fixture, world)).toEqual([
      'appointments.list: list call failed with 500',
    ]);
  });
});

describe('checkStaffScopedInput', () => {
  it('passes when another staffId is refused with 403 and no row is written', async () => {
    let rows = 0;
    const good = action('appointments.createManual', async (_slug, input) => {
      if ((input as { staffId: string }).staffId !== OWN_STAFF) return fail(403);
      rows++;
      return ok(null);
    });
    const fixture = { staffInput: (staffId: string) => ({ staffId }), countRows: async () => rows };
    expect(await checkStaffScopedInput(good, fixture, world)).toEqual([]);
  });

  it('reports a wrong status and rows written for another provider', async () => {
    let rows = 0;
    const leaky = action('appointments.createManual', async () => {
      rows++;
      return ok(null);
    });
    const fixture = { staffInput: (staffId: string) => ({ staffId }), countRows: async () => rows };
    expect(await checkStaffScopedInput(leaky, fixture, world)).toEqual([
      'appointments.createManual: staffId staff-b got 200, expected 403',
      'appointments.createManual: staffId staff-b wrote 1 row(s)',
      'appointments.createManual: staffId no-login-provider got 200, expected 403',
      'appointments.createManual: staffId no-login-provider wrote 1 row(s)',
    ]);
  });
});

describe('missingFixtures', () => {
  it('lists flagged actions without the fixture their flag needs', () => {
    const entries = [
      action('a', async () => ok(null), { appointmentScoped: true }),
      action('b', async () => ok(null), { appointmentListScoped: true }),
      action('c', async () => ok(null), { staffScopedInput: true }),
      action('d', async () => ok(null)),
    ];
    expect(missingFixtures(entries, { a: { appointmentInput: (id) => ({ id }) } })).toEqual([
      'b: appointmentListScoped needs listInput + staffIdsOf in MATRIX_FIXTURES',
      'c: staffScopedInput needs staffInput + countRows in MATRIX_FIXTURES',
    ]);
  });
});
