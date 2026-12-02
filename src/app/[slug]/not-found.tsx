import { th } from '@/i18n/th';
import styles from './shop.module.css';

export default function PublicShopNotFound() {
  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <span aria-hidden="true" className={styles.icon}>
          ⌕
        </span>
        <h1>{th.publicBooking.notFound}</h1>
      </section>
    </main>
  );
}
