import type { MemberRole } from '@/server/db/schema';

/**
 * Who is acting, in which shop (docs/architecture.md section 5).
 *
 * Built only at entry points from trusted sources: dashboard = slug in the path + membership
 * loaded from DB; public = slug; customer link = appointment row after signature verification.
 * Never built from a tenant id sent by the client.
 */
export interface TenantContext {
  readonly tenantId: string;
  /** Logged-in user (dashboard). Absent for public/customer-link requests. */
  readonly userId?: string;
  /** Role from the membership row, loaded from DB per request (never from the JWT). */
  readonly role?: MemberRole;
  /**
   * The `staff` row linked to userId in this tenant. `null` = staff member not linked to a
   * provider: sees 0 appointments and cannot create any (fail closed, architecture.md section 6).
   */
  readonly staffId?: string | null;
}
