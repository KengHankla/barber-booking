import type { MemberRole } from '@/server/modules/memberships/schema';
import { can, type Action } from '@/server/auth/policy';

/**
 * Dashboard menu (screens.md sitemap), derived from the RBAC policy so the menu can never offer
 * what the server would refuse. Staff: appointments (+ create when linked to a provider) only.
 */

export type NavKey =
  | 'appointments'
  | 'newAppointment'
  | 'services'
  | 'members'
  | 'hours'
  | 'holidays'
  | 'reports'
  | 'settings';

interface NavDefinition {
  key: NavKey;
  path: string;
  /** null = every member sees it (the page itself explains an unlinked staff account). */
  permission: Action | null;
  /** Page exists in this build (others arrive in M2-M5). */
  ready: boolean;
  /** Shown in the mobile bottom tab bar (owner). */
  primary: boolean;
  exact?: boolean;
}

const DEFINITIONS: NavDefinition[] = [
  { key: 'appointments', path: '', permission: null, ready: true, primary: true, exact: true },
  {
    key: 'newAppointment',
    path: '/appointments/new',
    permission: 'appointments.create',
    ready: false,
    primary: true,
  },
  {
    key: 'services',
    path: '/services',
    permission: 'catalog.manage',
    ready: false,
    primary: false,
  },
  { key: 'members', path: '/members', permission: 'members.manage', ready: true, primary: true },
  { key: 'hours', path: '/hours', permission: 'schedule.manage', ready: false, primary: false },
  {
    key: 'holidays',
    path: '/time-off',
    permission: 'schedule.manage',
    ready: false,
    primary: false,
  },
  { key: 'reports', path: '/reports', permission: 'reports.view', ready: false, primary: true },
  {
    key: 'settings',
    path: '/settings',
    permission: 'settings.manage',
    ready: false,
    primary: false,
  },
];

export interface NavItem {
  key: NavKey;
  href: string;
  exact: boolean;
  primary: boolean;
}

export function buildNav(input: {
  slug: string;
  role: MemberRole;
  staffId: string | null;
  /** Include menu entries whose pages are not built yet (tests / future). */
  includeUpcoming?: boolean;
}): NavItem[] {
  const base = `/app/${encodeURIComponent(input.slug)}`;
  const ctx = { tenantId: '', role: input.role, staffId: input.staffId };
  return DEFINITIONS.filter((d) => input.includeUpcoming || d.ready)
    .filter((d) => d.permission === null || can(ctx, d.permission))
    .map((d) => ({ key: d.key, href: base + d.path, exact: d.exact ?? false, primary: d.primary }));
}

export function isActive(item: { href: string; exact: boolean }, pathname: string): boolean {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
