/**
 * A guardian agrees for a child and later withdraws, with wording in the language spoken and the
 * hub out of reach. Run from the patients test, on a session already signed in: the demo clinic
 * has too few people, and a number too few codes an hour, for another sign-in.
 */
import type { Page, TestInfo } from '@playwright/test';
import { expect } from './fixtures.ts';

type Look = (page: Page, info: TestInfo, name: string) => Promise<void>;

export async function consentForAChild(
  page: Page,
  info: TestInfo,
  look: Look,
  { child, phone }: { child: string; phone: string },
) {
  await page.getByRole('button', { name: 'Register patient' }).click();
  const dialog = page.getByRole('dialog').filter({ has: page.locator('form') });
  await dialog.getByLabel(/^Mobile number/).fill(phone);
  await dialog.getByLabel(/^Full name/).fill(child);
  await dialog.getByLabel(/^Sex/).selectOption('female');
  await dialog.getByLabel('Age in years').fill('8');
  await dialog.getByLabel('Language for messages').selectOption('mr');
  await dialog.getByRole('button', { name: 'Register patient' }).click();

  const list = page.getByRole('list', { name: 'Consent', exact: true });
  const messagesRow = list.getByRole('listitem').filter({ hasText: 'Messages to their phone' });
  await expect(messagesRow.getByText('Not recorded')).toBeVisible();
  await expect(page.getByText('Under 18: a parent or guardian decides.')).toBeVisible();
  await look(page, info, 'consent-none');

  await page.getByRole('button', { name: 'Record consent: Messages to their phone' }).click();
  await expect(dialog.getByText('There is no written wording in मराठी yet.')).toBeVisible();
  await dialog.getByRole('button', { name: 'They agree: record it' }).click();
  await expect(dialog.getByText('Enter the guardian’s name and relation.')).toBeVisible();
  await dialog.getByLabel(/^Parent or guardian/).fill('Sunita');
  await dialog.getByLabel(/^Relation to the patient/).selectOption('mother');
  await look(page, info, 'consent-form');

  // With the hub out of reach nothing is saved or shown as agreed.
  await page.route('**/api/consent/**', (route) => route.abort());
  await dialog.getByRole('button', { name: 'They agree: record it' }).click();
  await expect(dialog.getByText('Nothing has been saved.')).toBeVisible();
  await page.unroute('**/api/consent/**');
  await dialog.getByRole('button', { name: 'They agree: record it' }).click();
  await expect(messagesRow.getByText('Agreed', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Withdraw consent: Messages to their phone' }).click();
  await dialog.getByLabel(/^Parent or guardian/).fill('Sunita');
  await dialog.getByLabel(/^Relation to the patient/).selectOption('mother');
  await dialog.getByRole('button', { name: 'Withdraw consent', exact: true }).click();
  await expect(messagesRow.getByText('Withdrawn', { exact: true })).toBeVisible();
  await page.getByText('Consent history').click();
  await expect(
    page.getByRole('list', { name: 'Consent history' }).getByRole('listitem'),
  ).toHaveCount(2);
  // Wherever the page has scrolled to, a button may lie half under the top bar.
  await page.evaluate(() => window.scrollTo(0, 0));
  await look(page, info, 'consent-history');
}
