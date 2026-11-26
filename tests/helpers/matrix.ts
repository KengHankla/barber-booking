import type { ActionResult } from '@/lib/errors';
import type { Action } from '@/server/auth/policy';

/**
 * Checks for the endpoint matrix (T1.12, architecture.md section 5). Each check returns a list
 * of violations (empty = pass) so it can be unit-tested on fake actions and reused by the real
 * matrix test once appointment endpoints exist (T4.6-T4.8 add MATRIX_FIXTURES entries).
 */

export interface MatrixAction {
  name: string;
  permission: Action;
  appointmentScoped: boolean;
  appointmentListScoped: boolean;
  staffScopedInput: boolean;
  invoke: (tenantSlug: string, input: unknown) => Promise<ActionResult<unknown>>;
}

/** How to call one flagged action. Keyed by action name in MATRIX_FIXTURES. */
export interface ScopedFixture {
  /** appointmentScoped: input that targets the appointment with this id. */
  appointmentInput?: (appointmentId: string) => unknown;
  /** appointmentListScoped: input for the list call... */
  listInput?: () => unknown;
  /** ...and the provider (staff) ids of the appointments it returned. */
  staffIdsOf?: (data: unknown) => string[];
  /** staffScopedInput: input that creates something for this provider... */
  staffInput?: (staffId: string) => unknown;
  /** ...and the number of rows in the target table (must not grow when refused). */
  countRows?: () => Promise<number>;
}

/** Shop A seen by staff member A (linked to provider `staffA.staffId`). */
export interface ScopedWorld {
  tenantSlug: string;
  staffA: { staffId: string };
  /** Other providers of the same shop: another staff member and one without a login. */
  otherStaffIds: string[];
  /** Appointments of those other providers. */
  foreignAppointmentIds: string[];
  /** Runs `fn` with the session of staff member A. */
  runAsStaffA: <T>(fn: () => Promise<T>) => Promise<T>;
}

const statusOf = (result: ActionResult<unknown>) => (result.ok ? 200 : result.status);

/** "Staff A opens an appointment of staff B (or of a provider without login) -> 404". */
export async function checkAppointmentScoped(
  action: MatrixAction,
  fixture: ScopedFixture,
  world: ScopedWorld,
): Promise<string[]> {
  const violations: string[] = [];
  for (const id of world.foreignAppointmentIds) {
    const result = await world.runAsStaffA(() =>
      action.invoke(world.tenantSlug, fixture.appointmentInput!(id)),
    );
    if (statusOf(result) !== 404) {
      violations.push(
        `${action.name}: staff A opening appointment ${id} got ${statusOf(result)}, expected 404`,
      );
    }
  }
  return violations;
}

/** "Lists seen by staff A contain none of staff B's or no-login providers' appointments". */
export async function checkAppointmentListScoped(
  action: MatrixAction,
  fixture: ScopedFixture,
  world: ScopedWorld,
): Promise<string[]> {
  const result = await world.runAsStaffA(() =>
    action.invoke(world.tenantSlug, fixture.listInput!()),
  );
  if (!result.ok) return [`${action.name}: list call failed with ${result.status}`];
  const seen = new Set(fixture.staffIdsOf!(result.data));
  return world.otherStaffIds
    .filter((id) => seen.has(id))
    .map((id) => `${action.name}: staff A saw appointments of ${id}`);
}

/** "Staff A passes another provider's staffId -> 403 and no row is written". */
export async function checkStaffScopedInput(
  action: MatrixAction,
  fixture: ScopedFixture,
  world: ScopedWorld,
): Promise<string[]> {
  const violations: string[] = [];
  for (const staffId of world.otherStaffIds) {
    const before = await fixture.countRows!();
    const result = await world.runAsStaffA(() =>
      action.invoke(world.tenantSlug, fixture.staffInput!(staffId)),
    );
    const written = (await fixture.countRows!()) - before;
    if (statusOf(result) !== 403) {
      violations.push(`${action.name}: staffId ${staffId} got ${statusOf(result)}, expected 403`);
    }
    if (written !== 0)
      violations.push(`${action.name}: staffId ${staffId} wrote ${written} row(s)`);
  }
  return violations;
}

/** Flagged actions must come with the fixture their check needs, or the matrix test fails. */
export function missingFixtures(
  actions: MatrixAction[],
  fixtures: Record<string, ScopedFixture>,
): string[] {
  const missing: string[] = [];
  for (const a of actions) {
    const f = fixtures[a.name] ?? {};
    if (a.appointmentScoped && !f.appointmentInput) {
      missing.push(`${a.name}: appointmentScoped needs appointmentInput in MATRIX_FIXTURES`);
    }
    if (a.appointmentListScoped && !(f.listInput && f.staffIdsOf)) {
      missing.push(
        `${a.name}: appointmentListScoped needs listInput + staffIdsOf in MATRIX_FIXTURES`,
      );
    }
    if (a.staffScopedInput && !(f.staffInput && f.countRows)) {
      missing.push(`${a.name}: staffScopedInput needs staffInput + countRows in MATRIX_FIXTURES`);
    }
  }
  return missing;
}
