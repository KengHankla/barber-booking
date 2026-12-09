import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CopyReference } from '@/app/[slug]/_components/copy-reference';
import styles from '@/app/[slug]/public-booking.module.css';
import { th } from '@/i18n/th';
import { formatInZone, isValidZone } from '@/lib/time';
import { getBookingConfirmation } from '@/server/modules/appointments/service';

export const metadata: Metadata = {
  title: th.publicBooking.confirmed,
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function ConfirmedPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; ref: string }>;
  searchParams: Promise<{ t?: string | string[] }>;
}) {
  const [{ slug, ref }, { t }] = await Promise.all([params, searchParams]);
  const details = await getBookingConfirmation(slug, ref, typeof t === 'string' ? t : undefined);
  if (!details) notFound();

  const copy = th.publicBooking;
  const {
    shopName,
    referenceCode,
    serviceName,
    staffName,
    startsAt,
    endsAt,
    timezone,
    customerTimezone,
  } = details;
  const customerTime =
    customerTimezone && customerTimezone !== timezone && isValidZone(customerTimezone);
  return (
    <main className={styles.page}>
      <header className={styles.header}>{shopName}</header>
      <h1>{copy.confirmed}</h1>
      <p>
        {copy.reference}: <strong>{referenceCode}</strong>
      </p>
      <div className={styles.referenceActions}>
        <CopyReference reference={referenceCode} />
      </div>
      <p>{copy.keepReference}</p>
      <dl>
        <dt>{copy.confirmedService}</dt>
        <dd>{serviceName}</dd>
        <dt>{copy.confirmedStaff}</dt>
        <dd>{staffName}</dd>
        <dt>{copy.confirmedWhen}</dt>
        <dd>
          {formatInZone(startsAt, timezone, 'dateLong')}
          <br />
          {formatInZone(startsAt, timezone, 'time')} – {formatInZone(endsAt, timezone, 'time')}
          <br />
          {copy.timezoneName(timezone)}
        </dd>
        {customerTime && (
          <>
            <dt>{copy.customerTime(customerTimezone)}</dt>
            <dd>
              {formatInZone(startsAt, customerTimezone, 'dateLong')}
              <br />
              {formatInZone(startsAt, customerTimezone, 'time')} –{' '}
              {formatInZone(endsAt, customerTimezone, 'time')}
            </dd>
          </>
        )}
      </dl>
      <a className={styles.actionLink} href={`/${encodeURIComponent(slug)}`}>
        {copy.bookAnother}
      </a>
    </main>
  );
}
