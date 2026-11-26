import { describe, expect, it } from 'vitest';
import { ACTIONS, APPOINTMENT_ACTIONS, can, type Action, type PolicyContext } from './policy';

const T = '11111111-1111-4111-8111-111111111111';
const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const owner: PolicyContext = { tenantId: T, userId: 'u1', role: 'owner', staffId: null };
const ownerBarber: PolicyContext = { ...owner, staffId: ME };
const staff: PolicyContext = { tenantId: T, userId: 'u2', role: 'staff', staffId: ME };
const unlinkedStaff: PolicyContext = { ...staff, staffId: null };
const anonymous: PolicyContext = { tenantId: T };

/** architecture.md section 6. true = allowed without a resource (entry-point check). */
const MATRIX: Record<Action, { owner: boolean; staff: boolean }> = {
  'settings.manage': { owner: true, staff: false },
  'catalog.manage': { owner: true, staff: false },
  'schedule.manage': { owner: true, staff: false },
  'members.manage': { owner: true, staff: false },
  'appointments.view': { owner: true, staff: true },
  'appointments.updateStatus': { owner: true, staff: true },
  'appointments.create': { owner: true, staff: true },
  'customers.viewContact': { owner: true, staff: true },
  'reports.view': { owner: true, staff: false },
  'jobs.view': { owner: true, staff: false },
  'payments.viewAmounts': { owner: true, staff: false },
  'payments.markRefunded': { owner: true, staff: false },
};

describe('can(): role x action table', () => {
  it('the matrix covers every action', () => {
    expect(Object.keys(MATRIX).sort()).toEqual([...ACTIONS].sort());
  });

  it.each(ACTIONS.map((a) => [a, MATRIX[a].owner, MATRIX[a].staff] as const))(
    '%s: owner=%s staff=%s',
    (action, ownerAllowed, staffAllowed) => {
      expect(can(owner, action)).toBe(ownerAllowed);
      expect(can(staff, action)).toBe(staffAllowed);
    },
  );

  it.each(ACTIONS)('%s: no role (not a member / public) is always denied', (action) => {
    expect(can(anonymous, action)).toBe(false);
    expect(can(anonymous, action, { staffId: ME })).toBe(false);
  });
});

describe('can(): appointment resources', () => {
  it.each(APPOINTMENT_ACTIONS)('%s: staff may act on own appointment only', (action) => {
    expect(can(staff, action, { staffId: ME })).toBe(true);
    expect(can(staff, action, { staffId: OTHER })).toBe(false);
  });

  it.each(APPOINTMENT_ACTIONS)('%s: owner may act on anyone, linked or not', (action) => {
    expect(can(owner, action, { staffId: OTHER })).toBe(true);
    expect(can(ownerBarber, action, { staffId: OTHER })).toBe(true);
    expect(can(ownerBarber, action, { staffId: ME })).toBe(true);
  });

  it.each(APPOINTMENT_ACTIONS)(
    '%s: staff with staffId = null is denied with or without a resource (fail closed)',
    (action) => {
      expect(can(unlinkedStaff, action)).toBe(false);
      expect(can(unlinkedStaff, action, { staffId: ME })).toBe(false);
      expect(can(unlinkedStaff, action, { staffId: OTHER })).toBe(false);
    },
  );

  it('owner-only actions stay denied for staff even on their own appointment', () => {
    expect(can(staff, 'payments.viewAmounts', { staffId: ME })).toBe(false);
    expect(can(staff, 'payments.markRefunded', { staffId: ME })).toBe(false);
  });

  it('APPOINTMENT_ACTIONS lists the actions scoped by appointment.staff_id', () => {
    expect([...APPOINTMENT_ACTIONS].sort()).toEqual([
      'appointments.create',
      'appointments.updateStatus',
      'appointments.view',
      'customers.viewContact',
    ]);
  });
});
