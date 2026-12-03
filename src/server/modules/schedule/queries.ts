import { asc } from 'drizzle-orm';
import { staff } from '@/server/db/schema';
import type { TenantTx } from '@/server/db/tenant';

/** Schedule queries shared by the hours and days-off pages. Run inside withTenant (RLS). */

export interface StaffOption {
  id: string;
  displayName: string;
  active: boolean;
}

/** Every provider of the shop (open and closed), in display order. */
export function selectStaffOptions(tx: TenantTx): Promise<StaffOption[]> {
  return tx
    .select({ id: staff.id, displayName: staff.displayName, active: staff.active })
    .from(staff)
    .orderBy(asc(staff.sortOrder), asc(staff.displayName), asc(staff.id));
}
