import { and, eq } from 'drizzle-orm';
import { parseLinkToken, verifyLink } from '@/lib/links';
import { appointments, services, staff } from '@/server/db/schema';
import { withTenant } from '@/server/db/tenant';
import { getPublicTenantBySlug } from '@/server/modules/tenants/service';

export async function getBookingConfirmation(slug: string, ref: string, token?: string) {
  if (!token) return null;
  const parsed = parseLinkToken(token);
  if (!parsed) return null;
  const tenant = await getPublicTenantBySlug(slug);
  if (!tenant) return null;

  return withTenant({ tenantId: tenant.id }, async (tx) => {
    const [row] = await tx
      .select({
        referenceCode: appointments.referenceCode,
        serviceName: appointments.serviceName,
        staffName: staff.displayName,
        startsAt: appointments.startsAt,
        endsAt: appointments.endsAt,
        customerTimezone: appointments.customerTimezone,
        linkVersion: appointments.linkVersion,
      })
      .from(appointments)
      .innerJoin(
        staff,
        and(eq(staff.id, appointments.staffId), eq(staff.tenantId, appointments.tenantId)),
      )
      .innerJoin(
        services,
        and(eq(services.id, appointments.serviceId), eq(services.tenantId, appointments.tenantId)),
      )
      .where(and(eq(appointments.id, parsed.id), eq(appointments.tenantId, tenant.id)))
      .limit(1);

    if (
      !row ||
      !verifyLink({ kind: 'appointment', token, version: row.linkVersion }) ||
      row.referenceCode !== ref
    ) {
      return null;
    }
    return {
      referenceCode: row.referenceCode,
      serviceName: row.serviceName,
      staffName: row.staffName,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      customerTimezone: row.customerTimezone,
      shopName: tenant.name,
      timezone: tenant.timezone,
    };
  });
}
