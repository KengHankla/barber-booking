import type { Metadata } from 'next';
import Link from 'next/link';
import { th } from '@/i18n/th';
import { listTimeZones } from '@/lib/time';
import styles from '@/app/(auth)/auth.module.css';
import { SignupForm } from './SignupForm';

export const metadata: Metadata = { title: `${th.signup.title} - Barber Booking` };

/** A1 สมัครเปิดร้าน (US-01, screens.md). */
export default function SignupPage() {
  return (
    <main id="main" className={styles.page}>
      <div className={styles.card}>
        <h1 className={styles.title}>{th.signup.title}</h1>
        <SignupForm timezones={listTimeZones()} />
        <p className={styles.footer}>
          {th.signup.haveAccount} <Link href="/login">{th.signup.loginLink}</Link>
        </p>
      </div>
    </main>
  );
}
