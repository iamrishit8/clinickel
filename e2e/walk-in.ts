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
  await waitingRoom(page, info, look, { name, doctor });
  await row.getByRole('button', { name: 'Left', exact: true }).click();
  await page.getByText(/^Seen or left/).click();
  await expect(row).toContainText('Left');
}

/**
 * Set up from the desk in a window of its own, on the real hub: it shows the token just sent to
 * vitals by a short name, and stops once turned off.
 */
async function waitingRoom(
  page: Page,
  info: TestInfo,
  look: Look,
  { name, doctor }: { name: string; doctor: string },
) {
  await page.getByRole('button', { name: 'Waiting-room screen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Waiting-room screen' });
  await dialog.getByLabel('Write and speak in').selectOption('en');
  await look(page, info, 'screen-setup');
  const opened = page.waitForEvent('popup');
  await dialog.getByRole('button', { name: 'Open in a new window' }).click();
  const tv = await opened;
  const card = tv.getByRole('region', { name: doctor });
  await expect(card).toBeVisible();
  await expect(card).not.toContainText(name);
  await expect(card).toContainText(name.split(' ')[0] ?? name);
  await look(tv, info, 'tv-real');

  await dialog
    .getByRole('button', { name: /^Turn off the screen/ })
    .last()
    .click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Turn off' }).click();
  await expect(tv.getByRole('status')).toContainText('turned off', { timeout: 15_000 });
  await tv.close();
  await dialog.getByRole('button', { name: 'Close' }).click();
}
