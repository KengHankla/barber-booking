import { z } from 'zod';
import { th } from '@/i18n/th';
import {
  OWNER_NAME_MAX_LENGTH,
  emailSchema,
  passwordSchema,
} from '@/server/modules/tenants/schema';

/** Input validation for the memberships module (US-03, T1.11). */

const roleSchema = z.enum(['owner', 'staff'], { error: th.members.errors.roleInvalid });
export type MemberRole = z.infer<typeof roleSchema>;

export const inviteSchema = z.object({ email: emailSchema, role: roleSchema });
export type InviteInput = z.input<typeof inviteSchema>;

export const changeRoleSchema = z.object({ membershipId: z.uuid(), role: roleSchema });
export const removeMemberSchema = z.object({ membershipId: z.uuid() });
export const revokeInvitationSchema = z.object({ invitationId: z.uuid() });

/** New account created from an invitation. */
export const newAccountSchema = z.object({
  name: z
    .string({ error: th.signup.errors.ownerNameRequired })
    .trim()
    .min(1, { error: th.signup.errors.ownerNameRequired })
    .max(OWNER_NAME_MAX_LENGTH, {
      error: th.signup.errors.ownerNameTooLong(OWNER_NAME_MAX_LENGTH),
    }),
  password: passwordSchema,
});
export type NewAccountInput = z.input<typeof newAccountSchema>;
