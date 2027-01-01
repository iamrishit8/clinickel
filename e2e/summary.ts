/**
 * The doctor's one-page summary: allergies asked about, recorded and taken off, with the hub out
 * of reach in between. Run from the patients test, on a patient's page with a doctor signed in.
 */
import type { Page, TestInfo } from '@playwright/test';
import { expect } from './fixtures.ts';
import { look } from './look.ts';

export async function patientSummary(page: Page, info: TestInfo) {
  const summary = page.getByRole('region', { name: 'Patient summary', exact: true });
  const allergies = summary.getByRole('region', { name: 'Allergies' });
  const dialog = page.getByRole('dialog').filter({ has: page.getByRole('heading') });
  await expect(allergies.getByText('Not recorded. Ask the patient')).toBeVisible();
  await expect(summary.getByText('No earlier visit is recorded here.')).toBeVisible();
  await look(page, info, 'summary-empty');

  await allergies.getByRole('button', { name: 'No known allergies' }).click();
  await expect(allergies.getByText('No known allergies.')).toBeVisible();

  // With the hub out of reach nothing is saved or shown as listed.
  await allergies.getByRole('button', { name: 'Add allergy' }).click();
  await dialog.getByLabel(/^Allergic to/).fill('Penicillin');
  await dialog.getByLabel('What happens (optional)').fill('Rash');
  await page.route('**/api/clinical/**', (route) => route.abort());
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('Nothing has been saved.')).toBeVisible();
  await page.unroute('**/api/clinical/**');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(allergies.getByRole('listitem').filter({ hasText: 'Penicillin' })).toBeVisible();
  await expect(allergies.getByText('No known allergies')).toBeHidden();

  for (const [button, field, value] of [
    ['Add medicine', /^Medicine/, 'Cetirizine 5 mg'],
    ['Add to history', /^Illness/, 'Asthma'],
  ] as const) {
    await summary.getByRole('button', { name: button }).click();
    await dialog.getByLabel(field).fill(value);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(summary.getByRole('listitem').filter({ hasText: value })).toBeVisible();
  }
  await look(page, info, 'summary');

  await summary.getByRole('button', { name: 'Take off: Cetirizine 5 mg' }).click();
  await look(page, info, 'summary-take-off');
  await dialog.getByRole('button', { name: 'No longer taking it' }).click();
  await expect(summary.getByRole('list', { name: 'Current medicines' })).toBeHidden();
  await summary.getByText('Taken off the lists').click();
  await expect(
    summary.getByRole('list', { name: 'Taken off the lists' }).getByRole('listitem'),
  ).toContainText('No longer taking it');

  // Opened again with the hub out of reach, nothing is claimed about allergies.
  await page.route('**/api/clinical/**', (route) => route.abort());
  await page.reload();
  await expect(summary.getByText('Allergies and medicines: Not checked.')).toBeVisible();
  await expect(summary.getByText('Penicillin')).toBeHidden();
  await page.unroute('**/api/clinical/**');
  await summary.getByRole('button', { name: 'Try again' }).click();
  await expect(allergies.getByRole('listitem').filter({ hasText: 'Penicillin' })).toBeVisible();
}
