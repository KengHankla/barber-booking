import type { Metadata } from 'next';
import Link from 'next/link';
import { th } from '@/i18n/th';
import styles from '@/app/(auth)/auth.module.css';
import { LoginForm } from './LoginForm';

export const metadata: Metadata = { title: `${th.login.title} - Barber Booking` };

/** A2 เข้าสู่ระบบ (US-02, screens.md). */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const one = (key: string) => {
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };
  const retryAfter = Number(one('retryAfter'));
  return (
    <main id="main" className={styles.page}>
      <div className={styles.card}>
        <h1 className={styles.title}>{th.login.title}</h1>
        <LoginForm
          callbackUrl={one('callbackUrl') ?? null}
          loggedOut={one('loggedOut') === '1'}
          initialError={one('error') ?? null}
          initialRetryAfter={Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null}
        />
        <p className={styles.footer}>
          {th.login.noAccount} <Link href="/signup">{th.login.signupLink}</Link>
        </p>
      </div>
    </main>
  );
}
