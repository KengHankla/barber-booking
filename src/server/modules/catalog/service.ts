import { eq } from 'drizzle-orm';
import { AppError } from '@/lib/errors';
import { logger } from '@/lib/logger';
import { services, tenants } from '@/server/db/schema';
import { withTenant } from '@/server/db/tenant';
import type { TenantContext } from '@/server/modules/_shared/context';
import { parseInput } from '@/server/modules/_shared/parse';
import {
  selectBookableStaff,
  selectPublicServices,
  selectServices,
  type BookableStaff,
  type ServiceRow,
} from './queries';
import {
  createServiceSchema,
  serviceValues,
  setServiceActiveSchema,
  updateServiceSchema,
} from './schema';

/**
 * Catalog module entry point (US-05 services, US-06 providers). Dashboard functions take the
 * TenantContext built by `tenantAction` / `requireTenantPermission`, which already checked
 * `catalog.manage`; RLS limits every query to the shop.
 */

export {
  createStaff,
  linkStaffUser,
  listStaff,
  renameStaff,
  setStaffActive,
  setStaffServices,
  type StaffOverview,
  type StaffRow,
  type LinkableMember,
} from './staff-service';
export type { BookableStaff, ServiceRow } from './queries';

export interface ServiceList {
  /** ISO 4217 code of the shop (tenants.currency), for labels and formatting. */
  currency: string;
  services: ServiceRow[];
}

/** Every service of the shop, open and closed, in display order. */
export async function listServices(ctx: TenantContext): Promise<ServiceList> {
  return withTenant(ctx, async (tx) => {
    const [tenant] = await tx
      .select({ currency: tenants.currency })
      .from(tenants)
      .where(eq(tenants.id, ctx.tenantId))
      .limit(1);
    if (!tenant) throw new AppError('NOT_FOUND');
    return { currency: tenant.currency, services: await selectServices(tx) };
  });
}

export async function createService(ctx: TenantContext, raw: unknown): Promise<{ id: string }> {
  const input = serviceValues(parseInput(createServiceSchema, raw));
  const [row] = await withTenant(ctx, (tx) =>
    tx
      .insert(services)
      .values({ tenantId: ctx.tenantId, ...input })
      .returning({ id: services.id }),
  );
  logger.info({ tenantId: ctx.tenantId, serviceId: row!.id, event: 'catalog.service.created' });
  return { id: row!.id };
}

export async function updateService(ctx: TenantContext, raw: unknown): Promise<void> {
  const { serviceId, ...values } = serviceValues(parseInput(updateServiceSchema, raw));
  const [row] = await withTenant(ctx, (tx) =>
    tx
      .update(services)
      .set(values)
      .where(eq(services.id, serviceId))
      .returning({ id: services.id }),
  );
  if (!row) throw new AppError('NOT_FOUND');
  logger.info({ tenantId: ctx.tenantId, serviceId, event: 'catalog.service.updated' });
}

/** Closing never deletes: booked appointments keep pointing at the row (US-05 AC2). */
export async function setServiceActive(ctx: TenantContext, raw: unknown): Promise<void> {
  const { serviceId, active } = parseInput(setServiceActiveSchema, raw);
  const [row] = await withTenant(ctx, (tx) =>
    tx
      .update(services)
      .set({ active })
      .where(eq(services.id, serviceId))
      .returning({ id: services.id }),
  );
  if (!row) throw new AppError('NOT_FOUND');
  logger.info({ tenantId: ctx.tenantId, serviceId, active, event: 'catalog.service.active' });
}

// Public side (used by the availability API, T2.9). The tenant comes from the resolved slug.

export function listPublicServices(tenantId: string): Promise<ServiceRow[]> {
  return withTenant({ tenantId }, (tx) => selectPublicServices(tx));
}

export function listBookableStaff(tenantId: string, serviceId: string): Promise<BookableStaff[]> {
  return withTenant({ tenantId }, (tx) => selectBookableStaff(tx, serviceId));
}
