'use server';

import { tenantAction } from '@/server/auth/tenant-action';
import {
  createServiceSchema,
  setServiceActiveSchema,
  updateServiceSchema,
} from '@/server/modules/catalog/schema';
import { createService, setServiceActive, updateService } from '@/server/modules/catalog/service';

/** Services (US-05, T2.2): Owner only via `catalog.manage`; Staff gets 403. */

export const createServiceAction = tenantAction(
  { name: 'services.create', permission: 'catalog.manage', input: createServiceSchema },
  async (ctx, input) => createService(ctx, input),
);

export const updateServiceAction = tenantAction(
  { name: 'services.update', permission: 'catalog.manage', input: updateServiceSchema },
  async (ctx, input) => {
    await updateService(ctx, input);
    return null;
  },
);

export const setServiceActiveAction = tenantAction(
  { name: 'services.setActive', permission: 'catalog.manage', input: setServiceActiveSchema },
  async (ctx, input) => {
    await setServiceActive(ctx, input);
    return null;
  },
);
