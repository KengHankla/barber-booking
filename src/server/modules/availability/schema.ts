import { z } from 'zod';
import { th } from '@/i18n/th';
import { isLocalDate } from '@/lib/time';

/** Public availability query. `date` is a Gregorian shop-local calendar date. */
export const availabilityQuerySchema = z.object({
  serviceId: z.uuid({ error: th.availability.errors.uuidInvalid }),
  staffId: z.uuid({ error: th.availability.errors.uuidInvalid }).optional(),
  date: z.string().refine(isLocalDate, 'วันที่ไม่ถูกต้อง'),
});

export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>;
