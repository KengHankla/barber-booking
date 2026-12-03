'use server';

import { tenantAction } from '@/server/auth/tenant-action';
import { shopSettingsSchema } from '@/server/modules/tenants/schema';
import { updateShopSettings } from '@/server/modules/tenants/service';

/** Shop settings (US-09, T2.6): Owner only via `settings.manage`; Staff gets 403. */
export const updateShopSettingsAction = tenantAction(
  { name: 'settings.update', permission: 'settings.manage', input: shopSettingsSchema },
  async (ctx, input) => {
    const saved = await updateShopSettings(ctx, input);
    // The slug never changes, so the client can stay on this page after saving.
    return { name: saved.name, timezone: saved.timezone, timezoneLocked: saved.timezoneLocked };
  },
);
