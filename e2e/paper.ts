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
  const draft = saved.getByRole('region', { name: 'Draft read by computer' });
  await expect(draft).toBeVisible({ timeout: 30_000 });
  await expect(draft).toContainText('Demonstration');
  await expect(draft.getByRole('list', { name: 'Medicines' })).toContainText('Febrinil');
  await expect(draft.getByRole('list', { name: 'Medicines' })).toContainText(
    'MedicineCould not be read',
  );
  // Each medicine is looked up in the catalogue, and what is not certain is said.
  const matches = draft.getByRole('group', { name: 'In the catalogue' });
  await expect(matches.nth(0)).toContainText('Febrinil (Paracetamol 650 mg)');
  await expect(matches.nth(1)).toContainText('Looks or sounds like: Levzen');
  await expect(matches.nth(2)).toContainText('No medicine chosen');
  await look(page, info, 'paper-reading');
}
