import Link from 'next/link';
import { redirect } from 'next/navigation';
import { LogoutButton } from '@/components/LogoutButton';
import { th } from '@/i18n/th';
import { requireSessionUserId } from '@/server/auth/session';
import { listUserShops } from '@/server/auth/tenant-context';
import styles from './app.module.css';

/** `/app`: go to the user's shop, or pick one when there are several (T1.9 will style this). */
export default async function AppIndexPage() {
  const userId = await requireSessionUserId('/app');
  const shops = await listUserShops(userId);
  if (shops.length === 1) redirect(`/app/${shops[0]!.slug}`);

  return (
    <main id="main" className={styles.page}>
      <div className={styles.header}>
        <h1 className={styles.title}>{th.app.chooseShop}</h1>
        <LogoutButton />
      </div>
      {shops.length === 0 ? (
        <p>{th.app.noShop}</p>
      ) : (
        <ul className={styles.list}>
          {shops.map((shop) => (
            <li key={shop.slug}>
              <Link href={`/app/${shop.slug}`}>
                <span>{shop.name}</span>
                <span className={styles.meta}>{th.app.roles[shop.role]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
