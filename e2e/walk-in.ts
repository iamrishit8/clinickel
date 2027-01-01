/**
 * A walk-in against the real hub: find them, give a token, send them on, and see them leave. Run
 * from the patients test, on the doctor already signed in.
 */
import type { Page, TestInfo } from '@playwright/test';
import { expect } from './fixtures.ts';

type Look = (page: Page, info: TestInfo, name: string) => Promise<void>;

export async function walkIn(
  page: Page,
  info: TestInfo,
  look: Look,
  { phone, name, doctor }: { phone: string; name: string; doctor: string },
) {
  await page.goto('/#/queue');
  const give = page.getByRole('region', { name: 'Give a token' });
  await give.getByLabel('Patient’s phone number or name').fill(phone);
  await give.getByRole('button', { name: 'Search', exact: true }).click();
  await give
    .getByRole('button', { name: `Choose ${name}` })
    .first()
    .click();
  await give.getByLabel('Doctor').selectOption({ label: doctor });
  await give.getByRole('button', { name: 'Give token' }).click();
  await expect(give.getByRole('status')).toContainText(`${name}, for ${doctor}`);

  const row = page
    .getByRole('region', { name: doctor })
    .getByRole('listitem')
    .filter({ hasText: name });
  await expect(row).toContainText('Waiting');
  await row.getByRole('button', { name: 'To vitals' }).click();
  await expect(row).toContainText('At vitals');
  await row.getByRole('button', { name: 'Vitals done' }).click();
  await expect(row).toContainText('Ready for the doctor');
  await look(page, info, 'queue-real');
  await row.getByRole('button', { name: 'Left', exact: true }).click();
  await page.getByText(/^Seen or left/).click();
  await expect(row).toContainText('Left');
}
