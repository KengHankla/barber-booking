import type { Metadata } from 'next';
import { Forbidden } from '@/components/Forbidden';
import { th } from '@/i18n/th';
import { can } from '@/server/auth/policy';
import { requireTenantContext } from '@/server/auth/tenant-context';
import { listTeam } from '@/server/modules/memberships/service';
import { MembersPanel } from './MembersPanel';

export const metadata: Metadata = { title: `${th.members.title} - Barber Booking` };

/** S2 (members part): owners invite, change roles, remove members, revoke invitations. */
export default async function MembersPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const ctx = await requireTenantContext(tenantSlug);
  if (!can(ctx, 'members.manage')) return <Forbidden backHref={`/app/${ctx.tenant.slug}`} />;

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
