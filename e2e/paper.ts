/**
 * A photo of a paper page: straightened and checked on the device, kept while the hub is out of
 * reach, then shown from the record. Run from the patients test, as the doctor.
 */
import type { Page, TestInfo } from '@playwright/test';
import { expect } from './fixtures.ts';
import { look } from './look.ts';

/** A page lying askew on a dark table, drawn by the browser and saved as a photo would be. */
async function photoOfPaper(page: Page) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 1200;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No canvas');
    context.fillStyle = '#4a3b2a';
    context.fillRect(0, 0, 900, 1200);
    context.translate(450, 600);
    context.rotate(0.08);
    context.fillStyle = '#d8d6d0';
    context.fillRect(-320, -450, 640, 900);
    context.fillStyle = '#1c1c50';
    context.font = '34px sans-serif';
    for (let line = 0; line < 12; line++) {
      context.fillText('Tab Samplemed 500 1-0-1 x 5 days', -280, -380 + line * 64);
    }
    return canvas.toDataURL('image/jpeg', 0.92).split(',')[1] ?? '';
  });
  return { name: 'page.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(data, 'base64') };
}

export async function paper(page: Page, info: TestInfo) {
  const section = page.getByRole('region', { name: 'Photos of paper' });
  const dialog = page.getByRole('dialog', { name: 'Check the photo' });
  const choose = async () =>
    section.getByLabel('Photo of a page').setInputFiles(await photoOfPaper(page));
  const saved = section.getByRole('list', { name: 'Pages on this record' }).getByRole('listitem');

  // With the hub out of reach everything happens on the device, and the photo waits there.
  await page.route('**/api/paper/**', (route) => route.abort());
  await choose();
  await expect(dialog.getByRole('list', { name: 'Checks of the photo' })).toHaveText(
    'No blur or glare found. Still check that you can read it.',
  );
  await look(page, info, 'paper-check');
  // A corner can be moved without a pointer.
  const corner = dialog.getByRole('button', { name: 'Top left corner' });
  const before = await corner.getAttribute('style');
  await corner.press('ArrowRight');
  await expect(corner).not.toHaveAttribute('style', before ?? '');
  // Another photo in place of this one.
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'Take again' }).click();
  await (await chooser).setFiles(await photoOfPaper(page));
  await expect(corner).toHaveAttribute('style', before ?? '');
  await dialog.getByRole('button', { name: 'Keep this page' }).click();
  await expect(dialog).toBeHidden();
  await expect(section.getByRole('img', { name: 'Page waiting to be sent' })).toBeVisible();
  await expect(page.getByText('1 entry is waiting to be sent.')).toBeVisible();
  await look(page, info, 'paper-waiting');
  await page.reload();
  await expect(section.getByRole('img', { name: 'Page waiting to be sent' })).toBeVisible();

  await page.unroute('**/api/paper/**');
  await expect(page.getByText('1 entry is waiting to be sent.')).toBeHidden({ timeout: 20_000 });
  await expect(saved).toHaveCount(1);
  await saved.getByRole('button', { name: /^Show the page/ }).click();
  await expect(saved.getByRole('img')).toBeVisible();
  await look(page, info, 'paper');

  // The test server has the simulator: whatever the photo shows, it answers with its sample.
  await saved.getByRole('button', { name: /^Read the writing/ }).click();
  await saved.getByRole('button', { name: /^Check against the paper/ }).click({ timeout: 30_000 });
  const check = page.getByRole('dialog', { name: 'Check the reading' });
  await expect(check).toContainText('Demonstration');
  await expect(check.getByRole('img', { name: /^Page photographed/ })).toBeVisible();
  // Each medicine is looked up in the catalogue, and what is not certain is said.
  const matches = check.getByRole('group', { name: 'In the catalogue' });
  await expect(matches.nth(0)).toContainText('Febrinil (Paracetamol 650 mg)');
  await expect(matches.nth(1)).toContainText('Looks or sounds like: Levzen');
  await expect(matches.nth(2)).toContainText('No medicine chosen');
  await look(page, info, 'paper-reading');

  // A field shows its place on the paper, and a place leads to its field.
  const place = check.getByRole('button', { name: 'Go to How often 1' });
  await check.getByRole('textbox', { name: 'How often 1' }).focus();
  await expect(place).toHaveAttribute('aria-current', 'true');
  await check.getByRole('button', { name: 'Go to Diagnosis 1' }).click();
  await expect(check.getByRole('textbox', { name: 'Diagnosis 1' })).toBeFocused();

  // Nothing is taken while anything is unchecked.
  const add = check.getByRole('button', { name: "Add to today's note and prescription" });
  await add.click();
  await expect(check).toContainText('Compare with the paper, then tick.');
  await expect(check).toContainText('Choose the medicine or leave it out.');
  await look(page, info, 'paper-unchecked');

  // The medicine whose name could not be read is left out; the doubtful one is taken as written.
  await check.getByRole('button', { name: 'Leave out Medicine 3' }).click();
  await check.getByRole('combobox', { name: 'Medicine 2' }).selectOption('written');
  // An abbreviation written out, which the next page is to remember.
  const writtenOut = 'Upper respiratory tract infection';
  await check.getByRole('textbox', { name: 'Diagnosis 1' }).fill(writtenOut);
  for (const tick of await check.getByRole('checkbox').all()) await tick.check();
  await expect(check).toContainText('Everything has been checked.');
  // A tick is for what was on screen: changing it asks again.
  const length = check.getByRole('textbox', { name: 'For how long 2' });
  const ticked = check.getByRole('checkbox', {
    name: 'Checked against the paper: For how long 2',
  });
  await length.fill('5 days');
  await expect(ticked).not.toBeChecked();
  await ticked.check();

  // With the hub out of reach nothing is added, and the checks are kept.
  await page.route('**/api/paper/use', (route) => route.abort());
  await add.click();
  await expect(check.getByRole('alert')).toContainText('cannot be reached');
  await check.getByRole('button', { name: 'Close' }).click();
  await saved.getByRole('button', { name: /^Check against the paper/ }).click();
  await expect(length).toHaveValue('5 days');
  await page.unroute('**/api/paper/use');

  // Nor while today's note has changes still on this device, which would clash with it.
  await check.getByRole('button', { name: 'Close' }).click();
  await page.route('**/api/clinical/save-note', (route) => route.abort());
  await page.getByRole('textbox', { name: 'Examination', exact: true }).fill('Chest clear');
  await saved.getByRole('button', { name: /^Check against the paper/ }).click();
  await expect(check).toContainText('still waiting on this device');
  await expect(add).toBeDisabled();
  await page.unroute('**/api/clinical/save-note');
  await expect(add).toBeEnabled({ timeout: 30_000 });
  await add.click();
  await expect(check).toBeHidden();
  await expect(saved).toContainText('Added to the visit of');
  await expect(page.getByRole('textbox', { name: 'Complaints' })).toHaveValue(/fever 3 days/);
  const written = page.getByRole('region', { name: 'Prescription for today' });
  await expect(written).toContainText('Febrinil');
  await expect(written).toContainText('Cetzen 10');
  await look(page, info, 'paper-added');

  // The next page with the same writing is filled from that, says so, and asks for a tick.
  await choose();
  await dialog.getByRole('button', { name: 'Keep this page' }).click();
  await expect(saved).toHaveCount(2);
  const next = saved.filter({ hasNotText: 'Added to the visit of' });
  await next.getByRole('button', { name: /^Read the writing/ }).click();
  await next.getByRole('button', { name: /^Check against the paper/ }).click({ timeout: 30_000 });
  const diagnosis = check.getByRole('textbox', { name: 'Diagnosis 1' });
  await expect(diagnosis).toHaveValue(writtenOut);
  await expect(check).toContainText('Filled in from your earlier correction');
  await expect(
    check.getByRole('checkbox', { name: 'Checked against the paper: Diagnosis 1' }),
  ).not.toBeChecked();
  await diagnosis.scrollIntoViewIfNeeded();
  await look(page, info, 'paper-learnt');
  // By the keyboard: on a phone the notice of the kept photo lies over the button.
  await page.keyboard.press('Escape');
  await expect(check).toBeHidden();
}
