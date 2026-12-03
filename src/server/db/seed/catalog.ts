import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '@/server/db/connection';
import { services, staff, staffServices } from '@/server/db/schema';

type SeedTx = Parameters<Parameters<Database['transaction']>[0]>[0];

const CATALOG: Array<{
  name: string;
  duration: number;
  price: number;
  deposit: number;
  active?: boolean;
}> = [
  { name: 'ตัดผม', duration: 45, price: 35000, deposit: 0 },
  { name: 'ทำสีผม', duration: 120, price: 180000, deposit: 30000 },
  { name: 'สระและไดร์', duration: 45, price: 50000, deposit: 0 },
  { name: 'สปาผม', duration: 60, price: 90000, deposit: 10000 },
  { name: 'จัดแต่งทรงพิเศษ', duration: 90, price: 120000, deposit: 0, active: false },
];

const PROVIDERS: Record<string, Array<{ name: string; linked?: boolean; services: number[] }>> = {
  suaijai: [
    { name: 'พี่นุ่น', linked: true, services: [0, 1, 2, 3] },
    { name: 'เมย์', services: [0, 1, 2, 3, 4] },
    { name: 'ฟ้า', services: [0, 2] },
  ],
  'kiwi-cuts': [
    { name: 'Tane', linked: true, services: [0, 2, 3] },
    { name: 'Mia', services: [0, 1, 2, 3, 4] },
    { name: 'Noah', services: [0, 2] },
  ],
};

export async function seedCatalog(tx: SeedTx, tenantId: string, slug: string) {
  const serviceIds: string[] = [];
  for (const [sortOrder, item] of CATALOG.entries()) {
    const [existing] = await tx
      .select({ id: services.id })
      .from(services)
      .where(and(eq(services.tenantId, tenantId), eq(services.name, item.name)))
      .limit(1);
    const values = {
      tenantId,
      name: item.name,
      durationMinutes: item.duration,
      priceMinor: item.price,
      depositMinor: item.deposit,
      active: item.active ?? true,
      sortOrder,
    };
    const [row] = existing
      ? await tx
          .update(services)
          .set(values)
          .where(eq(services.id, existing.id))
          .returning({ id: services.id })
      : await tx.insert(services).values(values).returning({ id: services.id });
    serviceIds.push(row!.id);
  }

  const providers = PROVIDERS[slug];
  if (!providers) throw new Error(`No catalog seed defined for ${slug}`);
  const staffIds: string[] = [];
  for (const [sortOrder, provider] of providers.entries()) {
    if (provider.linked) {
      const [account] = await tx
        .select({ id: staff.id })
        .from(staff)
        .where(and(eq(staff.tenantId, tenantId), eq(staff.displayName, provider.name)))
        .limit(1);
      if (account) {
        await tx.update(staff).set({ active: true, sortOrder }).where(eq(staff.id, account.id));
        staffIds.push(account.id);
        continue;
      }
      // The T1 seed creates the linked provider before this function runs.
      const [linked] = await tx
        .select({ id: staff.id })
        .from(staff)
        .where(and(eq(staff.tenantId, tenantId), eq(staff.displayName, provider.name)))
        .limit(1);
      if (!linked) throw new Error(`Missing linked demo provider ${slug}/${provider.name}`);
    }
    const [existing] = await tx
      .select({ id: staff.id })
      .from(staff)
      .where(
        and(
          eq(staff.tenantId, tenantId),
          eq(staff.displayName, provider.name),
          isNull(staff.userId),
        ),
      )
      .limit(1);
    const values = { tenantId, displayName: provider.name, active: true, sortOrder, userId: null };
    const [row] = existing
      ? await tx
          .update(staff)
          .set(values)
          .where(eq(staff.id, existing.id))
          .returning({ id: staff.id })
      : await tx.insert(staff).values(values).returning({ id: staff.id });
    staffIds.push(row!.id);
  }

  for (const [index, provider] of providers.entries()) {
    const staffId = staffIds[index]!;
    const wanted = provider.services.map((serviceIndex) => serviceIds[serviceIndex]!);
    await tx.delete(staffServices).where(eq(staffServices.staffId, staffId));
    for (const serviceId of wanted)
      await tx.insert(staffServices).values({ tenantId, staffId, serviceId });
  }
}
