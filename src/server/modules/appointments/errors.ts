import { AppError } from '@/lib/errors';
import { th } from '@/i18n/th';

export const bookingErrors = {
  /**
   * The start time breaks a booking rule (past, too soon or too far ahead, outside working hours,
   * on a break or a day off). 422 with the message on `startsAt`; not a race, so the customer
   * is told to pick another time rather than "someone just booked it" (SLOT_TAKEN, 409).
   */
  outsideRules: () =>
    new AppError('VALIDATION', undefined, {
      fields: { startsAt: th.publicBooking.errors.slotUnavailable },
    }),
  notFound: () => new AppError('NOT_FOUND'),
};
