import { describe, expect, it } from 'vitest';
import { buildNav, isActive } from './nav';

const keys = (items: { key: string }[]) => items.map((i) => i.key);

describe('buildNav (screens.md sitemap)', () => {
  it('owner gets the whole shop menu, in sitemap order', () => {
    const nav = buildNav({ slug: 'suaijai', role: 'owner', staffId: null, includeUpcoming: true });
    expect(keys(nav)).toEqual([
      'appointments',
      'newAppointment',
      'services',
      'members',
      'staff',
      'hours',
      'holidays',
      'reports',
      'settings',
    ]);
    expect(nav[0]!.href).toBe('/app/suaijai');
    expect(nav.find((i) => i.key === 'members')!.href).toBe('/app/suaijai/members');
    expect(nav.find((i) => i.key === 'staff')!.href).toBe('/app/suaijai/staff');
    expect(nav.find((i) => i.key === 'hours')!.href).toBe('/app/suaijai/hours');
    expect(nav.find((i) => i.key === 'holidays')!.href).toBe('/app/suaijai/time-off');
  });

  it('staff never sees settings, reports, members or catalog pages', () => {
    const nav = buildNav({ slug: 's', role: 'staff', staffId: 'x', includeUpcoming: true });
    expect(keys(nav)).toEqual(['appointments', 'newAppointment']);
  });

  it('staff not linked to a provider has no "create appointment" (fail closed)', () => {
    const nav = buildNav({ slug: 's', role: 'staff', staffId: null, includeUpcoming: true });
    expect(keys(nav)).toEqual(['appointments']);
  });

  it('hides pages that are not built yet by default', () => {
    expect(keys(buildNav({ slug: 's', role: 'owner', staffId: null }))).toEqual([
      'appointments',
      'services',
      'members',
      'staff',
      'hours',
      'holidays',
      'settings',
    ]);
    expect(keys(buildNav({ slug: 's', role: 'staff', staffId: 'x' }))).toEqual(['appointments']);
  });

  it('encodes the slug', () => {
    expect(buildNav({ slug: 'a b', role: 'owner', staffId: null })[0]!.href).toBe('/app/a%20b');
  });
});

describe('isActive', () => {
  it('home matches exactly, sections match by prefix', () => {
    const home = { key: 'appointments', href: '/app/s', exact: true };
    const members = { key: 'members', href: '/app/s/members', exact: false };
    expect(isActive(home, '/app/s')).toBe(true);
    expect(isActive(home, '/app/s/members')).toBe(false);
    expect(isActive(members, '/app/s/members')).toBe(true);
    expect(isActive(members, '/app/s/members/x')).toBe(true);
    expect(isActive(members, '/app/s/membersx')).toBe(false);
  });
});
