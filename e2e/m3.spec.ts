import { randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { th } from '@/i18n/th';
import { addLocalDays, formatInZone, localDateOf, wallToUtc, weekdayOf } from '@/lib/time';
import { parseBookingEnv, parseDbEnv } from '@/lib/env';
import { createDatabase, type DatabaseHandle } from '@/server/db/connection';

const copy = th.publicBooking;
const bangkok = 'Asia/Bangkok';
const auckland = 'Pacific/Auckland';
const phone = '0812345678';
const normalizedPhone = '+66812345678';
const holidayReason = `QA-004 ${randomUUID()}`;
const emailPrefix = `qa004-${randomUUID()}-`;
const emailPattern = `${emailPrefix}%@e2e.test`;
const clearLocalLimits = sql`DELETE FROM rate_limits WHERE key LIKE 'appointments:%'
  OR key IN ('availability:unknown', 'availability:127.0.0.1', 'availability:::1', 'availability:::ffff:127.0.0.1')`;

test.describe.configure({ mode: 'default' });

let system: DatabaseHandle;

test.beforeAll(() => {
  process.loadEnvFile('.env');
  system = createDatabase(parseDbEnv(process.env).DATABASE_SYSTEM_URL, { max: 2 });
});

test.beforeEach(async () => {
  await system.db.execute(clearLocalLimits);
});

test.afterEach(async () => {
  await system.db.transaction(async (db) => {
    await db.execute(sql`DELETE FROM time_off WHERE reason = ${holidayReason}`);
    await db.execute(sql`DELETE FROM appointment_status_events WHERE appointment_id IN (
      SELECT id FROM appointments WHERE customer_email::text LIKE ${emailPattern}
    )`);
    await db.execute(sql`DELETE FROM appointments WHERE customer_email::text LIKE ${emailPattern}`);
    await db.execute(clearLocalLimits);
  });
});

test.afterAll(async () => {
  await system?.close();
});

function customer(label: string) {
  return { name: `QA Booking ${label}`, email: `${emailPrefix}${label}@e2e.test` };
}

function workingDay(zone = bangkok, weekday = 5) {
  const today = localDateOf(new Date(), zone);
  // Saturday is also a full morning for all providers, before the seed holiday (+7).
  const offset = (weekday - weekdayOf(today, zone) + 7) % 7 || 1;
  return { offset, date: addLocalDays(today, offset) };
}

async function checkA11y(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations
      .filter(({ impact }) => impact === 'serious' || impact === 'critical')
      .map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })),
  ).toEqual([]);
}

function checkURL(page: Page, guest: ReturnType<typeof customer>) {
  const url = decodeURIComponent(page.url()).replaceAll('+', ' ');
  for (const value of [guest.name, guest.email, phone, normalizedPhone.slice(1)]) {
    expect(url).not.toContain(value);
  }
}

async function availability(
  page: Page,
  guest: ReturnType<typeof customer>,
  { slug = 'suaijai', provider = 1, offset = workingDay().offset } = {},
) {
  await page.goto(`/${slug}`);
  checkURL(page, guest);
  await page.getByRole('radio').first().click();
  checkURL(page, guest);
  await page.getByRole('radio').nth(provider).click();
  await page.getByRole('button', { name: copy.next, exact: true }).click();
  const zone = slug === 'kiwi-cuts' ? auckland : bangkok;
  const date = addLocalDays(localDateOf(new Date(), zone), offset);
  const loaded = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === `/api/public/${slug}/availability` && url.searchParams.get('date') === date
    );
  });
  await page.getByRole('region', { name: copy.chooseDate }).getByRole('button').nth(offset).click();
  expect((await loaded).status(), `availability for ${slug} on ${date}`).toBe(200);
  await expect(page.locator('section[aria-busy="false"]')).toBeVisible();
  checkURL(page, guest);
}

const slot = (page: Page, time: string) => page.getByRole('button', { name: time, exact: true });
const submit = (page: Page) => page.getByRole('button', { name: copy.confirm, exact: true });
const post = (page: Page) =>
  page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && response.url().endsWith('/appointments'),
  );

async function details(
  page: Page,
  guest: ReturnType<typeof customer>,
  time = '10:00',
  withPhone = false,
) {
  await slot(page, time).click();
  await page.getByRole('button', { name: copy.next, exact: true }).click();
  await page.locator('#customerName').fill(guest.name);
  await page.locator('#customerEmail').fill(guest.email);
  if (withPhone) await page.locator('#customerPhone').fill(phone);
  checkURL(page, guest);
}

async function confirmed(page: Page) {
  await expect(page.getByRole('heading', { name: copy.confirmed })).toBeVisible();
  await expect(page.getByText(new RegExp(`^${copy.reference}:`))).toBeVisible();
  return new URL(page.url());
}

async function shopCount() {
  const [row] = await system.db.execute<{ count: number }>(sql`SELECT count(*)::int AS count
    FROM appointments JOIN tenants ON tenant_id = tenants.id WHERE slug = 'suaijai'`);
  return row!.count;
}

async function catalog() {
  const rows = await system.db.execute<{ service_id: string; staff_id: string }>(sql`
    SELECT services.id AS service_id, staff.id AS staff_id
    FROM staff_services
    JOIN tenants ON tenants.id = staff_services.tenant_id
    JOIN services ON services.id = staff_services.service_id
    JOIN staff ON staff.id = staff_services.staff_id
    WHERE tenants.slug = 'suaijai' AND services.sort_order = 0 AND services.active AND staff.active
    ORDER BY staff.sort_order
  `);
  return { serviceId: rows[0]!.service_id, staffIds: rows.map(({ staff_id }) => staff_id) };
}

async function bookingRequest(
  request: APIRequestContext,
  start: Date,
  label: string,
  { serviceId, staffId }: { serviceId: string; staffId: string },
) {
  const guest = customer(label);
  return request.post('/api/public/suaijai/appointments', {
    data: {
      customerName: guest.name,
      customerEmail: guest.email,
      customerPhone: normalizedPhone,
      customerTimezone: bangkok,
      serviceId,
      staffId,
      startsAt: start.toISOString(),
      idempotencyKey: randomUUID(),
    },
  });
}

test('guest confirmation, privacy headers and tenant isolation, and booked slot disappears', async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  const guest = customer('privacy');
  await availability(page, guest);
  await details(page, guest, '10:00', true);
  await checkA11y(page);
  const response = post(page);
  await submit(page).click();
  const created = await response;
  expect(created.status()).toBe(201);
  const booking = await created.json();
  const url = await confirmed(page);
  expect(url.pathname).toBe(`/suaijai/confirmed/${booking.referenceCode}`);
  await expect(page.getByText(booking.referenceCode, { exact: true })).toBeVisible();
  const shopTime = page.locator('dd').filter({ hasText: copy.timezoneName(bangkok) });
  await expect(shopTime).toContainText(/10:00.*10:45/);
  checkURL(page, guest);
  await checkA11y(page);

  const valid = await context.request.get(url.href);
  expect(valid.status()).toBe(200);
  expect(valid.headers()).toMatchObject({
    'referrer-policy': 'no-referrer',
    'x-robots-tag': 'noindex, nofollow',
    'cache-control': 'no-store',
  });
  const html = await valid.text();
  for (const value of [guest.email, phone, normalizedPhone]) expect(html).not.toContain(value);
  const token = url.searchParams.get('t')!;
  const altered = `${token.slice(0, -1)}${token.endsWith('A') ? 'Q' : 'A'}`;
  for (const path of [
    url.pathname,
    `${url.pathname}?t=${encodeURIComponent(altered)}`,
    `/suaijai/confirmed/INVALID${url.search}`,
    url.pathname.replace('/suaijai/', '/kiwi-cuts/') + url.search,
  ]) {
    expect((await context.request.get(path)).status(), path.split('?')[0]).toBe(404);
  }

  const other = await browser.newContext({
    baseURL,
    timezoneId: bangkok,
    viewport: { width: 375, height: 812 },
  });
  try {
    const visitor = await other.newPage();
    await availability(visitor, customer('visitor'));
    await expect(slot(visitor, '10:00')).toHaveCount(0);
  } finally {
    await other.close();
  }
});

test('malformed and empty email show field errors; phone is optional', async ({ page }) => {
  const guest = customer('optional-phone');
  await availability(page, guest);
  await details(page, guest);
  const before = await shopCount();
  const email = page.locator('#customerEmail');
  for (const value of ['invalid-email', '']) {
    await email.fill(value);
    await submit(page).click();
    await expect(email).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#customerEmail-error')).toHaveText(copy.errors.emailInvalid);
    expect(await shopCount()).toBe(before);
  }
  await checkA11y(page);
  await email.fill(guest.email);
  await submit(page).click();
  await confirmed(page);
  expect(await shopCount()).toBe(before + 1);
});

test('double click and reload create exactly one appointment', async ({ page }) => {
  const guest = customer('double-click');
  await availability(page, guest);
  await details(page, guest);
  const before = await shopCount();
  await submit(page).dblclick();
  const url = await confirmed(page);
  await page.reload();
  expect((await confirmed(page)).href === url.href).toBe(true);
  expect(await shopCount()).toBe(before + 1);
});

test('concurrent customers for one barber get one booking and a recoverable conflict', async ({
  page,
  browser,
  baseURL,
}) => {
  const second = await browser.newContext({
    baseURL,
    timezoneId: bangkok,
    viewport: { width: 375, height: 812 },
  });
  const pages = [page, await second.newPage()];
  const guests = [customer('race-first'), customer('race-second')];
  try {
    for (const [index, tab] of pages.entries()) {
      await availability(tab, guests[index]!);
      await details(tab, guests[index]!, '10:00', true);
    }
    const before = await shopCount();
    let arrived = 0;
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    for (const tab of pages) {
      await tab.route(
        '**/api/public/suaijai/appointments',
        async (route) => {
          if (++arrived === pages.length) release();
          await barrier;
          await route.continue();
        },
        { times: 1 },
      );
    }
    const statuses = await Promise.all(
      pages.map(async (tab) => {
        const response = post(tab);
        await submit(tab).click();
        return (await response).status();
      }),
    );
    expect([...statuses].sort()).toEqual([201, 409]);
    await confirmed(pages[statuses.indexOf(201)]!);
    expect(await shopCount()).toBe(before + 1);
    const loserIndex = statuses.indexOf(409);
    const loser = pages[loserIndex]!;
    await expect(loser.getByRole('alert').filter({ hasText: copy.slotTaken })).toBeVisible();
    await checkA11y(loser);
    const alternative = loser
      .getByRole('region', { name: copy.alternatives })
      .getByRole('button')
      .first();
    await expect(alternative).toBeVisible();
    await alternative.click();
    await loser.getByRole('button', { name: copy.next, exact: true }).click();
    await expect(loser.locator('#customerName')).toHaveValue(guests[loserIndex]!.name);
    await expect(loser.locator('#customerEmail')).toHaveValue(guests[loserIndex]!.email);
    await expect(loser.locator('#customerPhone')).toHaveValue(phone);
    await submit(loser).click();
    await confirmed(loser);
    expect(await shopCount()).toBe(before + 2);
  } finally {
    await second.close();
  }
});

test('any barber assigns different staff until capacity is exhausted', async ({
  page,
  request,
}) => {
  const { serviceId, staffIds } = await catalog();
  // Thursday 10:00 is inside the shared shift for all three seeded providers.
  const { date, offset } = workingDay(bangkok, 4);
  const guest = customer('any-overflow');
  await availability(page, guest, { provider: 0, offset });
  await details(page, guest);
  for (const index of staffIds.keys()) {
    const response = await bookingRequest(request, wallToUtc(date, 600, bangkok), `any-${index}`, {
      serviceId,
      staffId: 'any',
    });
    expect(response.status()).toBe(201);
  }
  const rows = await system.db.execute<{ staff_id: string }>(sql`SELECT staff_id FROM appointments
    WHERE customer_email::text LIKE ${`${emailPrefix}any-%@e2e.test`}`);
  expect(rows.map(({ staff_id }) => staff_id).sort()).toEqual([...staffIds].sort());
  await submit(page).click();
  await expect(page.getByRole('alert').filter({ hasText: copy.slotTaken })).toBeVisible();
});

test('Kiwi Cuts confirmation shows Auckland and Bangkok dates and times', async ({ page }) => {
  const guest = customer('auckland');
  const { date, offset } = workingDay(auckland);
  await availability(page, guest, { slug: 'kiwi-cuts', offset });
  await details(page, guest);
  await submit(page).click();
  await confirmed(page);
  const start = wallToUtc(date, 600, auckland);
  const end = wallToUtc(date, 645, auckland);
  for (const [zone, label] of [
    [auckland, copy.timezoneName(auckland)],
    [bangkok, copy.customerTime(bangkok)],
  ] as const) {
    const dateText = formatInZone(start, zone, 'dateLong');
    const range = `${formatInZone(start, zone, 'time')} – ${formatInZone(end, zone, 'time')}`;
    const term = zone === auckland ? copy.confirmedWhen : label;
    const entry = page.locator('dt').filter({ hasText: term }).locator('+ dd');
    await expect(entry).toContainText(dateText);
    await expect(entry).toContainText(range);
    if (zone === auckland) await expect(entry).toContainText(label);
  }
});

test('holiday and lunch are absent from UI and rejected by the API', async ({ page, request }) => {
  const { serviceId, staffIds } = await catalog();
  const guest = customer('unavailable');
  await availability(page, guest, { offset: 7 });
  await expect(page.getByText(copy.empty, { exact: true })).toBeVisible();
  await availability(page, guest);
  await expect(slot(page, '12:00')).toHaveCount(0);
  const holiday = addLocalDays(localDateOf(new Date(), bangkok), 7);
  for (const [label, start] of [
    ['holiday', wallToUtc(holiday, 600, bangkok)],
    ['lunch', wallToUtc(workingDay().date, 720, bangkok)],
  ] as const) {
    const response = await bookingRequest(request, start, label, {
      serviceId,
      staffId: staffIds[0]!,
    });
    expect(response.status()).toBe(422);
    expect((await response.json()).fields.startsAt).toBeTruthy();
  }
});

test('booking rate limit rejects request eleven with Retry-After', async ({ request }) => {
  const { serviceId, staffIds } = await catalog();
  const start = wallToUtc(workingDay().date, 600, bangkok);
  let booked = false;
  // A burst that straddles the fixed-window boundary exercises two independent buckets.
  for (let burst = 0; burst < 2; burst++) {
    const statuses = [];
    const started = Math.floor(Date.now() / 60_000);
    let retryAfter = 0;
    const firstStatus = booked ? 409 : 201;
    for (let index = 0; index < 11; index++) {
      const response = await bookingRequest(request, start, `limit-${burst}-${index}`, {
        serviceId,
        staffId: staffIds[0]!,
      });
      statuses.push(response.status());
      booked ||= response.status() === 201;
      if (response.status() === 429) retryAfter = Number(response.headers()['retry-after']);
    }
    if (Math.floor(Date.now() / 60_000) === started) {
      expect(statuses).toEqual([firstStatus, ...Array<number>(9).fill(409), 429]);
      expect(retryAfter).toBeGreaterThan(0);
      return;
    }
    await system.db.execute(clearLocalLimits);
  }
  throw new Error('Both request bursts crossed the fixed-window boundary');
});

test('past, short-notice and beyond-horizon requests are rejected', async ({ request }) => {
  const { serviceId, staffIds } = await catalog();
  const now = new Date();
  const today = localDateOf(now, bangkok);
  const policy = parseBookingEnv(process.env);
  const starts = [
    ['past', wallToUtc(addLocalDays(today, -1), 600, bangkok)],
    ['short-notice', new Date(now.getTime() + policy.BOOKING_MIN_NOTICE_MINUTES * 30_000)],
    ['horizon', wallToUtc(addLocalDays(today, policy.BOOKING_MAX_ADVANCE_DAYS + 1), 600, bangkok)],
  ] as const;
  for (const [label, start] of starts) {
    if (label === 'short-notice' && policy.BOOKING_MIN_NOTICE_MINUTES === 0) continue;
    const response = await bookingRequest(request, start, label, {
      serviceId,
      staffId: staffIds[0]!,
    });
    expect(response.status(), label).toBe(422);
    expect((await response.json()).fields.startsAt).toBeTruthy();
  }
});

async function loginOwner(page: Page) {
  await page.goto('/login');
  await page.locator('form input[type="email"]').fill('owner@suaijai.example.com');
  await page.locator('form input[type="password"]').fill('demo-owner-pass');
  await page.locator('form button[type="submit"]').click();
  await expect(page).toHaveURL(/\/app\/suaijai/);
}

test('Owner sees holiday conflicts without cancellation and cannot edit timezone', async ({
  page,
  request,
}) => {
  const { serviceId, staffIds } = await catalog();
  const date = workingDay().date;
  const response = await bookingRequest(request, wallToUtc(date, 600, bangkok), 'owner', {
    serviceId,
    staffId: staffIds[0]!,
  });
  expect(response.status()).toBe(201);
  const booking = await response.json();
  await loginOwner(page);
  await page.goto('/app/suaijai/time-off');
  await page.locator('#time-off-startDate').click();
  await page.locator(`td[title="${date}"]`).click();
  await page.locator('#time-off-reason').fill(holidayReason);
  await page.locator('form button[type="submit"]').click();
  const alert = page.getByRole('alert').filter({ hasText: th.timeOff.conflictsTitle });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText(
    th.timeOff.conflictDetails(
      booking.serviceName,
      booking.staffName,
      customer('owner').name,
      booking.referenceCode,
    ),
  );
  await expect(alert).toContainText(
    th.timeOff.conflictRange(
      formatInZone(new Date(booking.startsAt), bangkok),
      formatInZone(new Date(booking.endsAt), bangkok),
    ),
  );
  await expect(alert).not.toContainText(customer('owner').email);
  await expect(alert).not.toContainText(/0812345678|66812345678/);
  const [row] = await system.db.execute<{ status: string }>(
    sql`SELECT status FROM appointments WHERE customer_email = ${customer('owner').email}`,
  );
  expect(row?.status).toBe('confirmed');
  await page.goto('/app/suaijai/settings');
  await expect(page.getByRole('combobox', { name: th.settings.timezone })).toBeDisabled();
  await expect(
    page.getByText(th.settings.errors.timezoneHasUpcoming, { exact: true }),
  ).toBeVisible();
});

// Deferred, not a bug: tasks.md T3.5 only requires the appointment to exist in the database
// ("dashboard มาใน M4"); the appointment list is T4.6. Un-fixme this test when T4.6 lands.
test('new guest appointment appears on Owner dashboard', async ({ page, request }) => {
  test.fixme(true, 'T4.6: Owner dashboard appointment list is built in M4');
  const { serviceId, staffIds } = await catalog();
  const response = await bookingRequest(
    request,
    wallToUtc(workingDay().date, 600, bangkok),
    'dashboard',
    {
      serviceId,
      staffId: staffIds[0]!,
    },
  );
  expect(response.status()).toBe(201);
  const { referenceCode } = await response.json();
  await loginOwner(page);
  await expect(page.getByText(referenceCode, { exact: true })).toBeVisible({ timeout: 3000 });
});
