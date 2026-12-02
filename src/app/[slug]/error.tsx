'use client';

import { th } from '@/i18n/th';
import styles from './shop.module.css';

export default function PublicShopError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className={styles.page}>
      <section className={styles.card} role="alert">
        <h1>{th.publicBooking.shopLoadError}</h1>
        <button type="button" onClick={reset}>
          {th.publicBooking.retry}
        </button>
      </section>
    </main>
  );
}
