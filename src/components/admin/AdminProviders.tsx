'use client';

import { AntdRegistry } from '@ant-design/nextjs-registry';
import { App, ConfigProvider } from 'antd';
import thTH from 'antd/locale/th_TH';
import type { ReactNode } from 'react';
import { antdTheme } from '@/styles/antd-theme';
import '@/styles/antd-admin.css';

/**
 * Ant Design for the dashboard (/app/*) and auth pages only (ADR-0008). Mounted by
 * app/app/layout.tsx and app/(auth)/layout.tsx, never by the root layout, so the public booking
 * page (/{slug}) ships no antd code or styles.
 *
 * - AntdRegistry collects the CSS-in-JS rules during SSR (useServerInsertedHTML) so the first
 *   paint is styled.
 * - App provides context-aware `modal` / `message` (App.useApp()): use them instead of the static
 *   Modal.confirm / message.* which ignore this theme and locale.
 */
export function AdminProviders({ children }: { children: ReactNode }) {
  return (
    <AntdRegistry>
      <ConfigProvider locale={thTH} theme={antdTheme}>
        <App component={false}>{children}</App>
      </ConfigProvider>
    </AntdRegistry>
  );
}
