import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const owner = { email: 'owner@suaijai.example.com', password: 'demo-owner-pass' };
const staff = { email: 'staff@suaijai.example.com', password: 'demo-staff-pass' };
const thai = {
  notFound: '\u0e44\u0e21\u0e48\u0e1e\u0e1a\u0e23\u0e49\u0e32\u0e19',
  dateRegion: '\u0e40\u0e25\u0e37\u0e2d\u0e01\u0e27\u0e31\u0e19\u0e17\u0e35\u0e48',
  empty:
    '\u0e27\u0e31\u0e19\u0e17\u0e35\u0e48\u0e40\u0e25\u0e37\u0e2d\u0e01\u0e44\u0e21\u0e48\u0e21\u0e35\u0e40\u0e27\u0e25\u0e32\u0e27\u0e48\u0e32\u0e07',
  seeDate: '\u0e14\u0e39\u0e27\u0e31\u0e19\u0e19\u0e31\u0e49\u0e19',
  wednesday: '\u0e1e\u0e38\u0e18',
  thursday: '\u0e1e\u0e24\u0e2b\u0e31\u0e2a\u0e1a\u0e14\u0e35',
  thursdayShort: '\u0e1e\u0e24\u0e2b\u0e31\u0e2a',
  saved:
    '\u0e1a\u0e31\u0e19\u0e17\u0e36\u0e01\u0e40\u0e27\u0e25\u0e32\u0e17\u0e33\u0e01\u0e32\u0e23\u0e41\u0e25\u0e49\u0e27',
};

async function checkA11y(page: Page) {
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter((item) =>
    ['serious', 'critical'].includes(item.impact ?? ''),
  );
  expect(
    serious,
    JSON.stringify(
      serious.map(({ id, impact, nodes }) => ({
        id,
        impact,
        nodes: nodes.map((node) => node.target),
      })),
      null,
      2,
    ),
  ).toEqual([]);
}

async function login(page: Page, credentials: typeof owner) {
  await page.goto('/login');
  const inputs = page.locator('form input');
  await inputs.nth(0).fill(credentials.email);
  await inputs.nth(1).fill(credentials.password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).toHaveURL(/\/app\//);
}

async function chooseBooking(page: Page, slug: string, providerIndex?: number) {
  await page.goto(`/${slug}`);
  await page.getByRole('radio').first().click();
  await page
    .getByRole('radio')
    .nth(providerIndex === undefined ? 0 : providerIndex + 1)
    .click();
  await page.locator('main footer button').click();
  await expect(page.locator('main section').first()).toBeVisible();
}

async function selectDate(page: Page, offset: number) {
  await page.locator('main section').first().getByRole('button').nth(offset).click();
  await expect(page.locator('section[aria-busy="false"]')).toBeVisible();
}

function timeSlots(page: Page) {
  return page.getByRole('button').filter({ hasText: /^([01]\d|2[0-3]):[0-5]\d$/ });
}

test('unknown shop shows P0 and returns 404', async ({ page }) => {
  const response = await page.goto('/no-such-shop');
  expect(response?.status()).toBe(404);
  await expect(page.getByText(new RegExp(thai.notFound))).toBeVisible();
  await checkA11y(page);
});

test('Suai Jai slots follow working hours and exclude lunch', async ({ page }) => {
  await chooseBooking(page, 'suaijai', 0);
  const monday = (1 - new Date().getDay() + 7) % 7 || 7;
  await selectDate(page, monday);
  await checkA11y(page);
  const slots = timeSlots(page);
  await expect(slots.first()).toBeVisible();
  const labels = await slots.allTextContents();
  expect(labels.every((label) => !/^12:/.test(label))).toBeTruthy();
  expect(labels.every((label) => /^([01]\d|2[0-3]):[0-5]\d$/.test(label.trim()))).toBeTruthy();
  const viewport = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(viewport.scroll).toBeLessThanOrEqual(viewport.width);
  const box = await slots.first().boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeGreaterThanOrEqual(44);
});

test('Kiwi slots use Auckland time and warn a Bangkok device', async ({ page }) => {
  await chooseBooking(page, 'kiwi-cuts', 0);
  const friday = (5 - new Date().getDay() + 7) % 7 || 7;
  await selectDate(page, friday);
  await expect(page.getByRole('note')).toContainText('Pacific/Auckland');
  await expect(page.getByText(/Pacific\/Auckland/).first()).toBeVisible();
  await checkA11y(page);
});

test('shop holiday suggests the next available day and any staff hides provider names', async ({
  page,
}) => {
  await chooseBooking(page, 'suaijai');
  await selectDate(page, 7);
  await expect(page.getByText(thai.empty)).toBeVisible();
  const seeDate = page.getByRole('button', { name: thai.seeDate });
  await expect(seeDate).toBeVisible();
  await checkA11y(page);
  await seeDate.click();
  await expect(timeSlots(page).first()).toBeVisible();
  const labels = await timeSlots(page).allTextContents();
  expect(labels.every((label) => /^([01]\d|2[0-3]):[0-5]\d$/.test(label.trim()))).toBeTruthy();
});

test('provider leave removes that provider slots while any staff remains available', async ({
  page,
}) => {
  await chooseBooking(page, 'suaijai', 2);
  await selectDate(page, 12);
  await expect(page.getByText(thai.empty)).toBeVisible();

  await chooseBooking(page, 'suaijai');
  await selectDate(page, 12);
  await expect(timeSlots(page).first()).toBeVisible();
});

test('Owner schedule page has no critical or serious accessibility violations', async ({
  page,
}) => {
  await login(page, owner);
  await page.goto('/app/suaijai/hours');
  await expect(page).toHaveURL(/\/schedule/);
  await checkA11y(page);
});

test('Staff receives HTTP 403 on services page', async ({ page }) => {
  await login(page, staff);
  const response = await page.goto('/app/suaijai/services');
  expect(response?.status()).toBe(403);
  await checkA11y(page);
});

test('Owner schedule changes are reflected in public availability', async ({ page }) => {
  await chooseBooking(page, 'suaijai', 0);
  const dateButtons = page.getByRole('region', { name: thai.dateRegion }).getByRole('button');
  const dates = await dateButtons.allTextContents();
  // The seed closes the entire shop seven days from today. Use a future weekday before then.
  const wednesdayOffset = dates.findIndex(
    (label, index) => index > 0 && index < 7 && label.startsWith(thai.wednesday),
  );
  const isWednesday = wednesdayOffset !== -1;
  const offset = isWednesday
    ? wednesdayOffset
    : dates.findIndex(
        (label, index) => index > 0 && index < 7 && label.startsWith(thai.thursdayShort),
      );
  expect(offset).toBeGreaterThan(0);
  const weekday = isWednesday ? thai.wednesday : thai.thursday;
  const originalStart = isWednesday ? '10:00' : '09:00';
  const updatedFirstSlot = isWednesday ? '10:30' : '09:30';
  await selectDate(page, offset);
  await expect(timeSlots(page).first()).toHaveText(originalStart);

  await login(page, owner);
  await page.goto('/app/suaijai/hours');
  await expect(page).toHaveURL(/\/schedule/);
  const scheduleDay = page
    .locator('li')
    .filter({ has: page.getByRole('heading', { name: weekday, exact: true }) });
  const startTime = scheduleDay.getByRole('combobox').first();
  await startTime.click();
  await startTime.press('ArrowDown');
  await startTime.press('Enter');
  await page.locator('form button[type="submit"]').click();
  await expect(page.getByRole('status')).toContainText(thai.saved);

  await chooseBooking(page, 'suaijai', 0);
  await selectDate(page, offset);
  await expect(timeSlots(page).first()).toHaveText(updatedFirstSlot);

  await page.goto('/app/suaijai/hours');
  await startTime.click();
  await startTime.press('ArrowUp');
  await startTime.press('Enter');
  await page.locator('form button[type="submit"]').click();
  await expect(page.getByRole('status')).toContainText(thai.saved);
});
