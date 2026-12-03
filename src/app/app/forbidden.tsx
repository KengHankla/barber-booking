import type { Metadata } from 'next';
import { Button, Result } from 'antd';
import { th } from '@/i18n/th';

export const metadata: Metadata = { title: `${th.app.forbidden.title} - Barber Booking` };

/** E403 (screens.md), rendered with HTTP 403 when a page calls forbidden(). */
/** Segment boundary inherits the dashboard provider and keeps Next's forbidden status handling. */
export default function ForbiddenPage() {
  return (
    <Result
      status="403"
      title={th.app.forbidden.title}
      subTitle={th.app.forbidden.body}
      extra={
        <Button type="primary" href="/app">
          {th.app.forbidden.back}
        </Button>
      }
    />
  );
}
