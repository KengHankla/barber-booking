import type { Metadata } from 'next';
import { th } from '@/i18n/th';
import { requireTenantPermission } from '@/server/auth/tenant-context';
import { listTeam } from '@/server/modules/memberships/service';
import { MembersPanel } from './MembersPanel';

export const metadata: Metadata = { title: `${th.members.title} - Barber Booking` };

/** S2 (members part): owners invite, change roles, remove members, revoke invitations. */
export default async function MembersPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  // Staff -> HTTP 403 (app/forbidden.tsx) before anything renders; other shops -> 404.
  const ctx = await requireTenantPermission(tenantSlug, 'members.manage');

  const team = await listTeam(ctx);
  return (
    <MembersPanel
      slug={ctx.tenant.slug}
      currentUserId={ctx.userId}
      members={team.members}
      invitations={team.invitations.map(({ expiresAt: _omit, ...inv }) => inv)}
    />
  );
}
