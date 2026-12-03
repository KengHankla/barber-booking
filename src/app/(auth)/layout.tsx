import type { ReactNode } from 'react';
import { AdminProviders } from '@/components/admin/AdminProviders';

/** Login, signup and invitation pages use the same antd setup as the dashboard (ADR-0008). */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return <AdminProviders>{children}</AdminProviders>;
}
