import { z } from 'zod';
import { isValidZone } from '@/lib/time';
import { th } from '@/i18n/th';

const uuid = z.uuid({ error: th.publicBooking.errors.inputInvalid });
export const bookAppointmentSchema = z.object({
  customerName: z
    .string()
    .trim()
    .min(1, th.publicBooking.errors.nameRequired)
    .max(120, th.publicBooking.errors.nameTooLong),
  customerEmail: z
    .email({ error: th.publicBooking.errors.emailInvalid })
    .trim()
    .max(254, th.publicBooking.errors.emailInvalid),
  customerPhone: z
    .string()
    .trim()
    .max(16, th.publicBooking.errors.phoneInvalid)
    .regex(/^\+[1-9][0-9]{1,14}$/, th.publicBooking.errors.phoneInvalid)
    .optional(),
  serviceId: uuid,
  staffId: z.union([uuid, z.literal('any')]),
  startsAt: z
    .string()
    .max(40, th.publicBooking.errors.dateInvalid)
    .pipe(z.iso.datetime({ offset: true, error: th.publicBooking.errors.dateInvalid })),
  customerTimezone: z
    .string()
    .max(128, th.publicBooking.errors.timezoneInvalid)
    .refine(isValidZone, th.publicBooking.errors.timezoneInvalid),
  idempotencyKey: z
    .string()
    .trim()
    .min(8, th.publicBooking.errors.idempotencyInvalid)
    .max(128, th.publicBooking.errors.idempotencyInvalid),
});
export type BookAppointmentInput = z.infer<typeof bookAppointmentSchema>;
