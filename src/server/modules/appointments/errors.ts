import { AppError } from '@/lib/errors';
import { th } from '@/i18n/th';

export const bookingErrors = {
  unavailable: () => new AppError('CONFLICT', th.publicBooking.errors.slotUnavailable),
  notFound: () => new AppError('NOT_FOUND'),
};
