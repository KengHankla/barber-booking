import type { Metadata } from 'next';
import Link from 'next/link';
import ui from '@/components/ui/ui.module.css';
import { th } from '@/i18n/th';
import { getSessionUserId } from '@/server/auth/session';
import { getInvitationForToken } from '@/server/modules/memberships/service';
import styles from '@/app/(auth)/auth.module.css';
import { InviteForm } from './InviteForm';

// The link is a credential (ADR-0006): keep it out of referrers and search engines.
export const metadata: Metadata = {
  title: `${th.invite.title} - Barber Booking`,
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

/** A3 รับคำเชิญ (US-03, screens.md). */
export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const lookup = await getInvitationForToken(token);

  if (lookup.status === 'invalid') {
    return (
      <main id="main" className={styles.page}>
        <div className={styles.card}>
          <h1 className={styles.title}>{th.invite.title}</h1>
          <div role="alert" className={ui.warning}>
            {th.invite.invalid}
          </div>
        </div>
      </main>
    );
  }

  const { invitation, accountExists } = lookup;
  const loggedIn = Boolean(await getSessionUserId());
  const mode = loggedIn ? 'accept' : accountExists ? 'login' : 'create';

  return (
    <main id="main" className={styles.page}>
      <div className={styles.card}>
        <h1 className={styles.title}>{th.invite.title}</h1>
        <p>{th.invite.intro(invitation.tenantName)}</p>
        <dl className={styles.facts}>
          <dt>{th.invite.invitedEmail}</dt>
          <dd>{invitation.email}</dd>
          <dt>{th.invite.role}</dt>
          <dd>{th.app.roles[invitation.role]}</dd>
        </dl>
        {mode === 'login' ? (
          <>
            <p>{th.invite.existingAccount}</p>
            <Link
              className={ui.primary}
              href={`/login?callbackUrl=${encodeURIComponent(`/invite/${token}`)}`}
            >
              {th.invite.loginToAccept}
            </Link>
          </>
        ) : (
          <InviteForm token={token} email={invitation.email} mode={mode} />
        )}
      </div>
    </main>
  );
}
