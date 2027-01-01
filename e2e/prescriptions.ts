/**
 * The prescription writer: a medicine written with the keyboard alone, refused while it does not
 * say enough, kept while the hub is away, and never written over a change made elsewhere. Run from
 * the patients test, as the doctor, on a patient's page.
 */
import type { Page, TestInfo } from '@playwright/test';
import { expect } from './fixtures.ts';
import { look } from './look.ts';

export async function prescriptionWriter(page: Page, info: TestInfo) {
  const script = page.getByRole('region', { name: 'Prescription for today' });
  const search = script.getByRole('combobox', { name: 'Find a medicine' });
  const box = (name: string) => script.getByRole('textbox', { name, exact: true });
  const lines = script.getByRole('list', { name: 'Medicines prescribed' }).getByRole('listitem');
  const advice = script.getByRole('textbox', { name: 'Advice to the patient' });
  const status = script.getByRole('status').last();
  await expect(script).toContainText('checks run as medicines are added.');

  // One medicine, hands on the keys throughout.
  await search.fill('amlodipine 5');
  await expect(script.getByRole('option').first()).toContainText('Amlodipine 5 mg');
  await search.press('Enter');
  await expect(box('Dose each time')).toBeFocused();
  await page.keyboard.type('1 tablet');
  await page.keyboard.press('Tab');
  await page.keyboard.type('10');
  await page.keyboard.press('Enter');
  await expect(script.getByText('Not understood. Write it like 1-0-1')).toBeVisible();
  await expect(box('When')).toBeFocused();
  await box('When').fill('101');
  await expect(script.getByText('Morning 1, night 1')).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('a');
  await page.keyboard.press('Tab');
  await page.keyboard.type('2w');
  await look(page, info, 'prescription-line');
  await page.keyboard.press('Enter');
  await expect(lines).toHaveCount(1);
  await expect(lines.first()).toContainText('1-0-1 (Morning 1, night 1) · After food · 2 weeks');
  await expect(search).toBeFocused();
  await expect(status).toHaveText('Saved');
  await page.reload();
  await expect(lines.first()).toContainText('1 tablet');

  // With the hub away a name is typed, and the prescription waits on the device.
  await page.route('**/api/medicines/search', (route) => route.abort());
  await page.route('**/api/prescriptions/save', (route) => route.abort());
  await search.fill('Gargle mix');
  await script.getByRole('button', { name: 'Use “Gargle mix” as typed' }).click();
  await box('Dose each time').fill('10');
  await box('When').fill('tds');
  await box('When').press('Enter');
  await expect(script.getByText('Say the unit')).toBeVisible();
  await box('Dose each time').fill('10 ml');
  await box('Dose each time').press('Enter');
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(1)).toContainText('Typed by name, not from the catalogue.');
  await expect(status).toHaveText('Not sent yet. Kept on this device.');
  await expect(page.getByText('1 entry is waiting to be sent.')).toBeVisible();
  await look(page, info, 'prescription-waiting');
  await page.reload();
  await expect(lines).toHaveCount(2);
  await page.unroute('**/api/medicines/search');
  await page.unroute('**/api/prescriptions/save');
  await advice.focus();
  await advice.blur();
  await expect(page.getByText('1 entry is waiting to be sent.')).toBeHidden({ timeout: 20_000 });

  // Changed on another screen meanwhile.
  const other = await page.context().newPage();
  await other.goto(page.url());
  const theirs = other.getByRole('region', { name: 'Prescription for today' });
  await theirs.getByRole('button', { name: 'Remove Gargle mix' }).click();
  await expect(theirs.getByRole('status').last()).toHaveText('Saved');
  await other.close();
  await advice.fill('Drink warm water');
  await expect(script.getByText('This prescription was changed somewhere else.')).toBeVisible();
  await look(page, info, 'prescription-clash');
  await script.getByRole('button', { name: 'Keep what I wrote' }).click();
  await expect(status).toHaveText('Saved');
  await page.reload();
  await expect(lines).toHaveCount(2);
  await expect(advice).toHaveValue('Drink warm water');
  await look(page, info, 'prescription');
}
