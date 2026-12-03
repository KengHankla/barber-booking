'use server';

import { tenantAction } from '@/server/auth/tenant-action';
import {
  createStaffSchema,
  linkStaffUserSchema,
  renameStaffSchema,
  setStaffActiveSchema,
  setStaffServicesSchema,
} from '@/server/modules/catalog/schema';
import {
  createStaff,
  linkStaffUser,
  renameStaff,
  setStaffActive,
  setStaffServices,
} from '@/server/modules/catalog/service';

/** Providers (US-06, T2.3): Owner only via `catalog.manage`; Staff gets 403. */

export const createStaffAction = tenantAction(
  { name: 'staff.create', permission: 'catalog.manage', input: createStaffSchema },
  async (ctx, input) => createStaff(ctx, input),
);

export const renameStaffAction = tenantAction(
  { name: 'staff.rename', permission: 'catalog.manage', input: renameStaffSchema },
  async (ctx, input) => {
    await renameStaff(ctx, input);
    return null;
  },
);

export const setStaffActiveAction = tenantAction(
  { name: 'staff.setActive', permission: 'catalog.manage', input: setStaffActiveSchema },
  async (ctx, input) => {
    await setStaffActive(ctx, input);
    return null;
  },
);

export const setStaffServicesAction = tenantAction(
  { name: 'staff.setServices', permission: 'catalog.manage', input: setStaffServicesSchema },
  async (ctx, input) => {
    await setStaffServices(ctx, input);
    return null;
  },
);

export const linkStaffUserAction = tenantAction(
  { name: 'staff.linkUser', permission: 'catalog.manage', input: linkStaffUserSchema },
  async (ctx, input) => {
    await linkStaffUser(ctx, input);
    return null;
  },
);
