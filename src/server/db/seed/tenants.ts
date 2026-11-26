/**
 * Demo shops (T1.13): a beauty salon in Bangkok and a barber in Auckland, to show different
 * time zones and DST. Providers without a login are added in T2.11.
 */
export interface DemoShop {
  slug: string;
  name: string;
  timezone: string;
}

export const DEMO_SHOPS: readonly DemoShop[] = [
  { slug: 'suaijai', name: 'ร้านสวยใจ', timezone: 'Asia/Bangkok' },
  { slug: 'kiwi-cuts', name: 'Kiwi Cuts Barber', timezone: 'Pacific/Auckland' },
];
