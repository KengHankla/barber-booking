import type { MemberRole } from '@/server/db/schema';

/**
 * Demo accounts (T1.13). The passwords are public demo values documented in README.md: they are
 * not secrets and must never be used outside local/demo databases.
 */
export interface DemoAccount {
  shopSlug: string;
  email: string;
  name: string;
  role: MemberRole;
  password: string;
  /** Display name of the linked provider row (staff accounts are bookable providers). */
  providerName?: string;
}

const OWNER_PASSWORD = 'demo-owner-pass';
const STAFF_PASSWORD = 'demo-staff-pass';

export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  {
    shopSlug: 'suaijai',
    email: 'owner@suaijai.example.com',
    name: 'สมศรี ใจดี',
    role: 'owner',
    password: OWNER_PASSWORD,
  },
  {
    shopSlug: 'suaijai',
    email: 'staff@suaijai.example.com',
    name: 'นุ่น',
    role: 'staff',
    password: STAFF_PASSWORD,
    providerName: 'พี่นุ่น',
  },
  {
    shopSlug: 'kiwi-cuts',
    email: 'owner@kiwicuts.example.com',
    name: 'Aroha Smith',
    role: 'owner',
    password: OWNER_PASSWORD,
  },
  {
    shopSlug: 'kiwi-cuts',
    email: 'staff@kiwicuts.example.com',
    name: 'Tane Walker',
    role: 'staff',
    password: STAFF_PASSWORD,
    providerName: 'Tane',
  },
];
