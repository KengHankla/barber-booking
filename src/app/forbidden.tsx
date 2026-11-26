import type { Metadata } from 'next';
import { Forbidden } from '@/components/Forbidden';
import { th } from '@/i18n/th';

export const metadata: Metadata = { title: `${th.app.forbidden.title} - Barber Booking` };

/** E403 (screens.md), rendered with HTTP 403 when a page calls forbidden(). */
export default function ForbiddenPage() {
  return (
    <main id="main" style={{ padding: 'var(--space-8) var(--space-4)' }}>
      <Forbidden backHref="/app" />
    </main>
  );
}
