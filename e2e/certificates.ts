/**
 * Issuing a certificate and a referral letter, printing them with their codes, checking a code as
 * a stranger would, and cancelling. Run from the patients test, as the doctor, after `signing`.
 */
import type { Page, TestInfo } from '@playwright/test';
import { expect } from './fixtures.ts';
import { look } from './look.ts';

export async function certificates(page: Page, info: TestInfo) {
  const name = `Signing ${info.project.name}`;
  const section = page.getByRole('region', { name: 'Certificates and letters' });
  const form = section.getByRole('form');
  const box = (label: string) => form.getByRole('textbox', { name: label });
  const issue = form.getByRole('button', { name: 'Issue', exact: true });
  const confirm = page.getByRole('alertdialog');

  // Takes away the prescription sheet left by `signing`, whose stand-in print never finishes.
  await page.reload();
  await section.getByRole('button', { name: 'New medical certificate' }).click();
  await expect(issue).toBeDisabled();
  await box('Suffering from').fill('Viral fever');
  await expect(form).toContainText('1 day of rest');
  await look(page, info, 'certificate-form');

  // Nothing is issued or queued with the hub away, and what was typed stays.
  await page.route('**/api/certificates/issue', (route) => route.abort());
  await issue.click();
  await confirm.getByRole('button', { name: 'Issue' }).click();
  await expect(form.getByRole('alert')).toContainText('the clinic server cannot be reached');
  await expect(box('Suffering from')).toHaveValue('Viral fever');
  await page.unroute('**/api/certificates/issue');

  await issue.click();
  await expect(confirm).toContainText(`for ${name}?`);
  await confirm.getByRole('button', { name: 'Issue' }).click();
  await expect(form).toBeHidden();
  const list = section.getByRole('list', { name: 'Certificates and letters' });
  await expect(list).toContainText('Medical certificate');
  await expect(list).toContainText('Rest from');

  await section.getByRole('button', { name: 'New referral letter' }).click();
  await box('Referred to').fill('Dr. Rao, physician');
  await box('Reason for referral').fill('Fever not settling');
  await form.getByRole('button', { name: 'Add from the record' }).click();
  await expect(box('History, findings and treatment so far')).toHaveValue(/^Allergies: /);
  await expect(box('History, findings and treatment so far')).toHaveValue(/Amlocor/);
  await issue.click();
  await confirm.getByRole('button', { name: 'Issue' }).click();
  await expect(list).toContainText('To Dr. Rao, physician');
  await look(page, info, 'certificates');

  await page.evaluate(() => {
    window.print = () => undefined;
  });
  await list
    .getByRole('button', { name: /Medical certificate/ })
    .first()
    .click();
  const sheet = page.locator('body > .ck-slip');
  await page.emulateMedia({ media: 'print' });
  await expect(sheet).toBeVisible();
  for (const words of [name, 'Registration no.', 'Viral fever', 'Signature', 'Scan to check']) {
    await expect(sheet).toContainText(words);
  }
  await expect(sheet.getByRole('img', { name: 'Code to check this document' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('certificate-sheet.png'), fullPage: true });
  const address = (await sheet.getByText(/\/visit\.html#\/c\//).textContent()) ?? '';
  await page.emulateMedia({ media: 'screen' });

  // Whoever scans it is signed in to nothing.
  const browser = page.context().browser();
  if (!browser) throw new Error('No browser to open a second window in');
  const stranger = await browser.newContext();
  const check = await stranger.newPage();
  await check.goto(address);
  await expect(check.getByText('Issued by this clinic')).toBeVisible();
  await expect(check.getByText(name)).toBeVisible();
  await expect(check.getByText('Viral fever')).toHaveCount(0);
  await look(check, info, 'certificate-check');

  await list.getByRole('button', { name: /^Cancel certificate: Medical certificate/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Why it is cancelled' }).fill('Wrong dates');
  await dialog.getByRole('button', { name: 'Cancel certificate' }).click();
  await expect(list).toContainText('Wrong dates');

  await check.reload();
  await expect(check.getByText(/^Cancelled by the clinic on/)).toBeVisible();
  await check.goto(address.replace(/.{22}$/, 'x'.repeat(22)));
  await check.reload();
  await expect(check.getByText(/No certificate was found/)).toBeVisible();
  await stranger.close();
}
