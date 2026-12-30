/**
 * Photographs of the gallery and the shell, compared with the ones in `e2e/__screenshots__`.
 * After an intended change: `pnpm test:e2e visual --update-snapshots`, then look at each picture.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

// Text is drawn differently on each system, so pictures are only comparable where they were made.
test.skip(
  Boolean(process.env.CI) || process.platform !== 'darwin',
  'the pictures were made on the macOS build machine',
);

/** A fixed time, so nothing on screen changes from one run to the next. */
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-31T10:42:00+05:30'));
});

const sections = ['type', 'components', 'data', 'states', 'tones', 'scripts', 'colours'];

async function openGallery(page: Page) {
  await page.goto('/#/gallery');
  await expect(page.getByRole('heading', { name: 'Components' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

test('every section of the gallery', async ({ page }) => {
  await openGallery(page);
  for (const id of sections) {
    await expect.soft(page.locator(`[data-gallery="${id}"]`)).toHaveScreenshot(`${id}.png`);
  }
});

test('overlays', async ({ page }) => {
  await openGallery(page);

  await page.getByRole('button', { name: 'New patient' }).click();
  await page.getByRole('button', { name: 'Add patient' }).click();
  await expect(page.getByText('Enter the patient’s name.')).toBeVisible();
  await expect.soft(page).toHaveScreenshot('dialog.png');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Token actions' }).click();
  await expect.soft(page.getByRole('menu')).toHaveScreenshot('menu.png');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Show a problem' }).click();
  await expect
    .soft(page.getByRole('region', { name: 'Notifications' }))
    .toHaveScreenshot('toast.png');
});

test('the app shell', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: /^Connected/ })).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect.soft(page).toHaveScreenshot('shell.png');

  await page.getByRole('button', { name: 'Search actions' }).click();
  await expect.soft(page).toHaveScreenshot('palette.png');
});

test.describe('in Hindi', () => {
  test.use({ locale: 'hi-IN' });

  test('the app shell', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: /^जुड़ा है/ })).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await expect.soft(page).toHaveScreenshot('shell-hi.png');

    await page.getByRole('button', { name: 'दिखावट और भूमिका' }).click();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await expect.soft(page).toHaveScreenshot('preferences-hi.png');
  });
});
