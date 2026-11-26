import { and, asc, eq } from 'drizzle-orm';
import { services, staff, staffServices } from '@/server/db/schema';
import type { TenantTx } from '@/server/db/tenant';

/**
 * Catalog queries shared by the dashboard and the public booking side (T2.9). Run inside a
 * tenant transaction: RLS limits rows to the shop, so no tenant filter is repeated here.
 */

export const serviceColumns = {
  id: services.id,
  name: services.name,
  durationMinutes: services.durationMinutes,
  priceMinor: services.priceMinor,
  depositMinor: services.depositMinor,
  active: services.active,
};

export interface ServiceRow {
  id: string;
  name: string;
  durationMinutes: number;
  priceMinor: number;
  depositMinor: number;
  active: boolean;
}

const serviceOrder = [asc(services.sortOrder), asc(services.name), asc(services.id)];
const staffOrder = [asc(staff.sortOrder), asc(staff.displayName), asc(staff.id)];

export function selectServices(tx: TenantTx): Promise<ServiceRow[]> {
  return tx
    .select(serviceColumns)
    .from(services)
    .orderBy(...serviceOrder);
}

/** Services customers may book (US-05 AC2: closed services are not offered). */
export function selectPublicServices(tx: TenantTx): Promise<ServiceRow[]> {
  return tx
    .select(serviceColumns)
    .from(services)
    .where(eq(services.active, true))
    .orderBy(...serviceOrder);
}

export interface BookableStaff {
  id: string;
  displayName: string;
}

/**
 * Providers a customer may pick for a service (US-06): active, linked to the service through
 * staff_services, and the service itself active. Providers without a login are included.
 */
export function selectBookableStaff(tx: TenantTx, serviceId: string): Promise<BookableStaff[]> {
  return tx
    .select({ id: staff.id, displayName: staff.displayName })
    .from(staff)
    .innerJoin(staffServices, eq(staffServices.staffId, staff.id))
    .innerJoin(services, eq(services.id, staffServices.serviceId))
    .where(
      and(
        eq(staffServices.serviceId, serviceId),
        eq(staff.active, true),
        eq(services.active, true),
      ),
    )
    .orderBy(...staffOrder);
}
