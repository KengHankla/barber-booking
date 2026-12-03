import { notFound } from 'next/navigation';
import { th } from '@/i18n/th';
import { getPublicTenantBySlug } from '@/server/modules/tenants/service';
import { getPublicCatalog } from '@/server/modules/catalog/service';
import { localDateOf, utcOffsetLabel } from '@/lib/time';
import { resolveBookingParams } from './booking-logic';
import { PublicBooking } from './public-booking';
import styles from './shop.module.css';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const tenant = await getPublicTenantBySlug(slug);
  return { title: tenant ? `จองคิว ${tenant.name} - Barber Booking` : 'Barber Booking' };
}

export default async function PublicShopPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const tenant = await getPublicTenantBySlug(slug);
  if (!tenant) notFound();
  const catalog = await getPublicCatalog(tenant.id);
  if (catalog.services.length === 0 || catalog.staff.length === 0 || !catalog.hasWorkingHours) {
    return (
      <main className={styles.page}>
        <section className={styles.card}>
          <h1>{tenant.name}</h1>
          <p>{th.publicBooking.unavailable(tenant.name)}</p>
          <p>
            {th.publicBooking.timezoneLabel(
              tenant.timezone,
              utcOffsetLabel(new Date(), tenant.timezone),
            )}
          </p>
        </section>
      </main>
    );
  }
  const now = new Date();
  const query = await searchParams;
  const selected = resolveBookingParams(
    new URLSearchParams(
      Object.entries(query).flatMap(([key, value]) =>
        (Array.isArray(value) ? value : value === undefined ? [] : [value]).map((item) => [
          key,
          item,
        ]),
      ),
    ),
    catalog.services,
    catalog.staff,
    localDateOf(now, tenant.timezone),
  );
  return (
    <PublicBooking
      slug={tenant.slug}
      shopName={tenant.name}
      timezone={tenant.timezone}
      offset={utcOffsetLabel(now, tenant.timezone)}
      today={localDateOf(now, tenant.timezone)}
      currency={catalog.currency}
      services={catalog.services.map(({ id, name, durationMinutes, priceMinor, depositMinor }) => ({
        id,
        name,
        durationMinutes,
        priceMinor,
        depositMinor,
      }))}
      staff={catalog.staff}
      initialSelection={selected}
    />
  );
}
