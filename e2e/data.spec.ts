import { expect, test } from './fixtures.ts';

test.beforeEach(async ({ page, context }) => {
  await page.goto('/#/gallery');
  await expect(page.getByRole('heading', { name: 'Data', exact: true })).toBeVisible();
  // Everything below happens with the network gone.
  await context.setOffline(true);
});

test('the screen never scrolls sideways', async ({ page }) => {
  const spill = () => page.evaluate(() => document.body.scrollWidth - innerWidth);
  expect(await spill()).toBeLessThanOrEqual(0);
  for (const button of await page.getByRole('button', { name: 'Show as table' }).all())
    await button.click();
  expect(await spill()).toBeLessThanOrEqual(0);
});

test('loading, empty, failed and saved copies are told apart', async ({ page }) => {
  const view = page.getByRole('region', { name: 'Data', exact: true });
  const table = page.getByRole('table', { name: 'Token queue' });
  const empty = view.getByText('No patients waiting');
  await expect(table.getByRole('rowheader', { name: 'A-014' })).toBeVisible();

  await page.getByRole('button', { name: 'Loading', exact: true }).click();
  await expect(view.getByRole('status').filter({ hasText: 'Loading…' })).toBeVisible();
  await expect(empty).toBeHidden();

  await page.getByRole('button', { name: 'Failed' }).click();
  await expect(view.getByRole('alert')).toContainText('The queue could not be loaded');
  await expect(empty).toBeHidden();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(table).toBeVisible();

  await page.getByRole('button', { name: 'Empty' }).click();
  await expect(empty).toBeVisible();
  await expect(table).toBeHidden();

  await page.getByRole('button', { name: 'Saved copy' }).click();
  await expect(page.getByText('Offline. Saved copy from 10:42.')).toBeVisible();
  await expect(table).toBeVisible();
});

test('a chart is read from the keyboard, and says where a reading is missing', async ({ page }) => {
  const chart = page.getByRole('img', { name: 'Blood pressure (mmHg)' });
  const figure = page.getByRole('figure').filter({ hasText: 'Blood pressure (mmHg)' });
  await chart.focus();
  await page.keyboard.press('End');
  await expect(figure.getByText('132 Systolic')).toBeVisible();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(figure.getByText('Not recorded Systolic')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(figure.getByText('Not recorded Systolic')).toBeHidden();
});

test('a chart is read by pointing at it', async ({ page }) => {
  const chart = page.getByRole('img', { name: 'Visits by hour' });
  await chart.scrollIntoViewIfNeeded();
  const box = await chart.boundingBox();
  await chart.click({ position: { x: (box?.width ?? 0) - 12, y: 100 } });
  await expect(page.getByText('4 Visits')).toBeVisible();
});

test('every chart has a table view', async ({ page }) => {
  const figure = page.getByRole('figure').filter({ hasText: 'Blood pressure (mmHg)' });
  await figure.getByRole('button', { name: 'Show as table' }).click();
  const table = figure.getByRole('table');
  await expect(table.getByRole('row', { name: 'Sep Not recorded Not recorded' })).toBeVisible();
  await expect(figure.locator('p', { hasText: 'Target under 140' })).toBeVisible();
  await expect(figure.getByRole('img')).toBeHidden();
  await figure.getByRole('button', { name: 'Show as table' }).click();
  await expect(figure.getByRole('img', { name: 'Blood pressure (mmHg)' })).toBeVisible();
});
