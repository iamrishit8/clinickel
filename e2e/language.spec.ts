import type { Page } from '@playwright/test';
import { expect, OWNER, signInAs, test } from './fixtures.ts';

const phone = (name: string) => /android|iphone/.test(name);

async function open(page: Page) {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

/** Latin words on screen or in names, other than the few that Hindi writes that way too. */
async function englishLeft(page: Page) {
  // Link addresses are not words anyone reads.
  const text = (await page.locator('body').ariaSnapshot()).replace(/^.*\/url:.*$/gm, '');
  const quoted = [...text.matchAll(/"([^"]*)"|: (.*)$/gm)].map((match) => match[1] ?? match[2]);
  return (
    quoted
      .join(' ')
      .replace(/Clinickel|English|Ctrl|Wi-Fi|\bK\b/g, '')
      // Names are what people typed, in whatever script they chose.
      .replaceAll(OWNER.fullName, '')
      // The standard Hindi time format writes am and pm this way.
      .replace(/(\d) ?[ap]m\b/g, '$1')
      .match(/[A-Za-z]{2,}/g)
  );
}

test('the language is chosen on the device and kept', async ({ page }) => {
  await open(page);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  await page.getByRole('button', { name: 'Display' }).click();
  await page.getByRole('radio', { name: 'हिन्दी' }).check();
  await expect(page.getByRole('dialog', { name: 'दिखावट' })).toBeVisible();
  await page.keyboard.press('Escape');

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'आज' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
  await expect(page).toHaveTitle('आज · Clinickel');
});

test.describe('on a device set to Hindi', () => {
  test.use({ locale: 'hi-IN' });

  test.beforeEach(async ({ page }) => {
    await open(page);
    await expect(page.getByRole('button', { name: /^जुड़ा है/ })).toBeVisible();
  });

  test('every screen and dialog of the shell is in Hindi', async ({ page }, info) => {
    for (const address of ['/', '/#/queue', '/#/consultations', '/#/nothing']) {
      await page.goto(address);
      await expect(page.getByRole('button', { name: /^जुड़ा है/ })).toBeVisible();
      expect(await englishLeft(page), address).toBeNull();
    }
    for (const button of ['दिखावट', /^जुड़ा है/, 'काम खोजें']) {
      await page.getByRole('button', { name: button }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      expect(await englishLeft(page), String(button)).toBeNull();
      await page.keyboard.press('Escape');
    }
    if (phone(info.project.name)) {
      await page.getByRole('button', { name: 'अन्य' }).click();
      expect(await englishLeft(page), 'more').toBeNull();
    }
  });

  test('actions are found by Hindi or English words', async ({ page }) => {
    await page.getByRole('button', { name: 'काम खोजें' }).click();
    const search = page.getByRole('combobox', { name: 'काम खोजें' });
    for (const query of ['कतार', 'queue']) {
      await search.fill(query);
      await expect(page.getByRole('option')).toHaveText(['कतार खोलें']);
    }
    await search.fill('english');
    await page.getByRole('option', { name: 'भाषा बदलें: English' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  });

  test('says in Hindi that the hub is lost', async ({ page }) => {
    await page.route('**/health/ready', (route) => route.abort('connectionrefused'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByRole('status').filter({ hasText: 'संपर्क नहीं' })).toBeVisible();
    expect(await englishLeft(page)).toBeNull();
  });

  test('stays in Hindi, and can change language, with no network', async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Playwright cannot reload offline in its WebKit');
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('status').filter({ hasText: 'नेटवर्क नहीं' })).toBeVisible();

    await page.getByRole('button', { name: 'दिखावट' }).click();
    await page.getByRole('radio', { name: 'English' }).check();
    await expect(page.getByRole('dialog', { name: 'Display' })).toBeVisible();
  });

  test('fits the screen, with every tab label inside its tab', async ({ page }, info) => {
    await signInAs(page, ['receptionist']);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(() => {
      const tooWide = (node: Element) => node.scrollWidth > node.clientWidth;
      const tabs = [...document.querySelectorAll('nav li > *')];
      return { page: tooWide(document.documentElement), tabs: tabs.filter(tooWide).length };
    });
    expect(overflow.page).toBe(false);
    if (phone(info.project.name)) expect(overflow.tabs).toBe(0);
  });
});
