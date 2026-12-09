import { AppError } from '@/lib/errors';
import { consumeRateLimit } from '@/server/modules/auth/rate-limit';
import { findTenantBySlug } from '@/server/modules/tenants/lookup';
import { bookAppointment } from './book';
import type { BookAppointmentInput } from './schema';

export { getBookingConfirmation } from './confirmation';

export function consumeAppointmentRateLimit(ip: string, slug: string) {
  return consumeRateLimit(`appointments:${ip}:${slug.toLowerCase()}`, {
    limit: 10,
    windowSeconds: 60,
  });
}

export async function bookPublicAppointment(slug: string, input: BookAppointmentInput) {
  const tenant = await findTenantBySlug(slug);
  if (!tenant) throw new AppError('NOT_FOUND');
  const result = await bookAppointment(tenant.id, input);
  return { ...result, tenantTimezone: tenant.timezone };
}
