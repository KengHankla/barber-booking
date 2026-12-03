'use server';

import { tenantAction } from '@/server/auth/tenant-action';
import { copyScheduleSchema, saveScheduleSchema } from '@/server/modules/schedule/schema';
import { copyStaffSchedule, saveStaffSchedule } from '@/server/modules/schedule/service';

/** Weekly hours and breaks (US-07, T2.4): Owner only via `schedule.manage`; Staff gets 403. */

export const saveScheduleAction = tenantAction(
  { name: 'schedule.save', permission: 'schedule.manage', input: saveScheduleSchema },
  async (ctx, input) => {
    await saveStaffSchedule(ctx, input);
    return null;
  },
);

export const copyScheduleAction = tenantAction(
  { name: 'schedule.copy', permission: 'schedule.manage', input: copyScheduleSchema },
  async (ctx, input) => copyStaffSchedule(ctx, input),
);
