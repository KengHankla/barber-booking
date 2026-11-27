import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Card, Space } from 'antd';
import { LogoutButton } from '@/components/LogoutButton';
import { th } from '@/i18n/th';
import { requireSessionUserId } from '@/server/auth/session';
import { listUserShops } from '@/server/auth/tenant-context';

/** `/app`: go to the user's shop, or pick one when there are several (T1.9 will style this). */
export default async function AppIndexPage() {
  const userId = await requireSessionUserId('/app');
  const shops = await listUserShops(userId);
  if (shops.length === 1) redirect(`/app/${shops[0]!.slug}`);

  return (
    <main
      id="main"
      style={{ maxWidth: 900, margin: '0 auto', padding: 'var(--space-6) var(--space-4)' }}
    >
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <h1>{th.app.chooseShop}</h1>
          <LogoutButton />
        </div>
        {shops.length === 0 ? (
          <p>{th.app.noShop}</p>
        ) : (
          <Space direction="vertical" style={{ width: '100%' }}>
            {shops.map((shop) => (
              <Card key={shop.slug} size="small">
                <Link href={`/app/${shop.slug}`}>
                  <Space direction="vertical">
                    <strong>{shop.name}</strong>
                    <span>{th.app.roles[shop.role]}</span>
                  </Space>
                </Link>
              </Card>
            ))}
          </Space>
        )}
      </Space>
    </main>
  );
}
