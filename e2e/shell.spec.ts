import { expect, signInAs, test } from './fixtures.ts';

const phone = (name: string) => /android|iphone/.test(name);

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
});

async function viewAs(page: import('@playwright/test').Page, role: string) {
  await signInAs(page, [role]);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

test('navigation follows the signed-in role', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Main' });
  await viewAs(page, 'pharmacist');
  await expect(nav.getByRole('link')).toHaveText(['Today', 'Pharmacy', 'Billing']);
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');

  await page.reload();
  await expect(nav.getByRole('link')).toHaveText(['Today', 'Pharmacy', 'Billing']);
});

test('a screen outside the role is refused, and an unknown one not found', async ({ page }) => {
  await page.goto('/#/consultations');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Not available for your role');
  await page.goto('/#/nothing');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
});

test('a phone reaches every screen through the tab bar and More', async ({ page }, info) => {
  test.skip(!phone(info.project.name), 'phone layout');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link')).toHaveCount(4);
  await nav.getByRole('button', { name: 'More' }).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Pharmacy' }).click();

  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Pharmacy' })).toBeFocused();
});

test('the command palette goes where asked, from the keyboard alone', async ({ page }, info) => {
  test.skip(phone(info.project.name), 'keyboard');
  await page.keyboard.press('Control+Alt+k');
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox', { name: 'Search actions' });
  await expect(search).toBeFocused();
  await search.fill('upi');
  await expect(page.getByRole('option')).toHaveText(['Go to Billing']);
  await page.keyboard.press('Enter');

  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Billing' })).toBeFocused();

  await page.keyboard.press('Control+k');
  await search.fill('no such thing');
  await expect(page.getByText('Nothing matches.')).toBeVisible();
});

test('the palette opens by touch and offers only what the role can see', async ({ page }) => {
  await viewAs(page, 'lab');
  await page.getByRole('button', { name: 'Search actions' }).click();
  await expect(page.getByRole('option', { name: /^Go to/ })).toHaveText([
    'Go to Today',
    'Go to Labs',
    'Go to Patients',
  ]);
  await page.getByRole('option', { name: 'Go to Labs' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Labs' })).toBeVisible();
});

test('the palette does not open over another dialog', async ({ page }, info) => {
  test.skip(phone(info.project.name), 'keyboard');
  await page.getByRole('button', { name: 'Display' }).click();
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('combobox', { name: 'Search actions' })).toBeHidden();
});

test('says so when the hub stops answering, and when it is back', async ({ page }) => {
  await expect(page.getByRole('button', { name: /^Connected/ })).toBeVisible();

  await page.route('**/health/ready', (route) => route.abort('connectionrefused'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('status').filter({ hasText: 'Cannot reach' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^No connection/ })).toBeVisible();

  await page.unroute('**/health/ready');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('button', { name: /^Connected/ })).toBeVisible();
  await expect(page.getByText('Cannot reach')).toBeHidden();
});

test('a slow old check does not replace newer news', async ({ page }) => {
  await expect(page.getByRole('button', { name: /^Connected/ })).toBeVisible();

  // The first check from here on hangs until released, then fails; later ones answer.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let asked = 0;
  await page.route('**/health/ready', async (route) => {
    if (++asked > 1) return route.continue();
    await held;
    await route.abort('connectionrefused');
  });
  const focus = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await focus();
  await expect.poll(() => asked).toBe(1);
  const answered = page.waitForResponse('**/health/ready');
  await focus();
  await (await answered).finished();
  const failed = page.waitForEvent('requestfailed');
  release();
  await failed;

  // Long enough for a wrong update to have been drawn.
  await page.waitForTimeout(200);
  await expect(page.getByRole('button', { name: /^Connected/ })).toBeVisible();
});

test('reopens with no network at all, and says it has none', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Playwright cannot reload offline in its WebKit');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await context.setOffline(true);
  await page.reload();

  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'no network' })).toBeVisible();
  await page.goto('/#/queue');
  await expect(page.getByRole('heading', { level: 1, name: 'Queue' })).toBeVisible();
});

test('fits the screen without sideways scrolling', async ({ page }) => {
  for (const role of ['owner', 'receptionist']) {
    await viewAs(page, role);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  }
});

test('a field chosen right after moving to a screen keeps the cursor', async ({ page }) => {
  await viewAs(page, 'doctor');
  // The frame in which the heading would be focused is held back until the field has been chosen.
  await page.evaluate(() => {
    const held: FrameRequestCallback[] = [];
    const real = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => held.push(callback);
    window.addEventListener('test:frame', () => {
      window.requestAnimationFrame = real;
      held.forEach((callback) => callback(performance.now()));
    });
    window.location.hash = '#/patients';
  });
  const search = page.getByLabel('Mobile number or name');
  await search.focus();
  await page.evaluate(() => window.dispatchEvent(new Event('test:frame')));
  await expect(search).toBeFocused();
});
