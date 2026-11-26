import Link from 'next/link';
import { th } from '@/i18n/th';
import styles from './Forbidden.module.css';

/** E403 (screens.md): explain instead of redirecting silently. */
export function Forbidden({ backHref }: { backHref: string }) {
  return (
    <section className={styles.box} aria-labelledby="forbidden-title">
      <h1 id="forbidden-title" className={styles.title}>
        {th.app.forbidden.title}
      </h1>
      <p>{th.app.forbidden.body}</p>
      <Link href={backHref} className={styles.back}>
        {th.app.forbidden.back}
      </Link>
    </section>
  );
}
