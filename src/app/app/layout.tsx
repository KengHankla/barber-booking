import type { ReactNode } from 'react';
import { AdminProviders } from '@/components/admin/AdminProviders';

/** Every dashboard page (/app, /app/{slug}/...) renders inside the antd providers (ADR-0008). */
export default function DashboardLayout({ children }: { children: ReactNode }) {
  return <AdminProviders>{children}</AdminProviders>;
}
