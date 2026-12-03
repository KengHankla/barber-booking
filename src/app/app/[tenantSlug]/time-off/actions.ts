'use server';

import { tenantAction } from '@/server/auth/tenant-action';
import { createTimeOffSchema, deleteTimeOffSchema } from '@/server/modules/schedule/schema';
import { createTimeOff, deleteTimeOff } from '@/server/modules/schedule/service';

/** Days off (US-08, T2.5): Owner only via `schedule.manage`; Staff gets 403. */

export const createTimeOffAction = tenantAction(
  { name: 'timeOff.create', permission: 'schedule.manage', input: createTimeOffSchema },
  async (ctx, input) => createTimeOff(ctx, input),
);

export const deleteTimeOffAction = tenantAction(
  { name: 'timeOff.delete', permission: 'schedule.manage', input: deleteTimeOffSchema },
  async (ctx, input) => {
    await deleteTimeOff(ctx, input);
    return null;
  },
);
