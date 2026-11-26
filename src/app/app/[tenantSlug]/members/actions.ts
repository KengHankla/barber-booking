'use server';

import { tenantAction } from '@/server/auth/tenant-action';
import {
  changeRoleSchema,
  inviteSchema,
  removeMemberSchema,
  revokeInvitationSchema,
} from '@/server/modules/memberships/schema';
import {
  changeMemberRole,
  createInvitation,
  removeMember,
  revokeInvitation,
} from '@/server/modules/memberships/service';

/**
 * Team management actions (US-03, T1.11). Each is registered in the tenantAction registry and
 * called from the client as `action(tenantSlug, input)`.
 */

export const inviteMemberAction = tenantAction(
  { name: 'members.invite', permission: 'members.manage', input: inviteSchema },
  async (ctx, input) => {
    const { invitationId, token } = await createInvitation(ctx, input);
    return { invitationId, path: `/invite/${token}` };
  },
);

export const changeMemberRoleAction = tenantAction(
  { name: 'members.changeRole', permission: 'members.manage', input: changeRoleSchema },
  async (ctx, input) => {
    await changeMemberRole(ctx, input);
    return null;
  },
);

export const removeMemberAction = tenantAction(
  { name: 'members.remove', permission: 'members.manage', input: removeMemberSchema },
  async (ctx, input) => {
    await removeMember(ctx, input);
    return null;
  },
);

export const revokeInvitationAction = tenantAction(
  { name: 'members.revokeInvitation', permission: 'members.manage', input: revokeInvitationSchema },
  async (ctx, input) => {
    await revokeInvitation(ctx, input);
    return null;
  },
);
