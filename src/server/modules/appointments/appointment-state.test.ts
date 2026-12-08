import { describe, expect, it } from 'vitest';
import { APPOINTMENT_STATES, canTransition } from './appointment-state';

const allowed = new Set([
  'pending_payment>confirmed',
  'pending_payment>expired',
  'pending_payment>cancelled',
  'confirmed>completed',
  'confirmed>no_show',
  'confirmed>cancelled',
  'expired>confirmed',
]);
describe('appointment state machine', () => {
  it.each(
    APPOINTMENT_STATES.flatMap((from) => APPOINTMENT_STATES.map((to) => [from, to] as const)),
  )('%s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(allowed.has(from + '>' + to));
  });
  it('rejects cancelled -> completed', () =>
    expect(canTransition('cancelled', 'completed')).toBe(false));
});
