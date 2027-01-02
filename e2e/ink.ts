/**
 * Today's handwriting: drawn on the sheet, saved, rubbed out, and kept on the device while the hub
 * is out of reach. Run from the patients test, as the doctor.
 */
import type { Locator, Page, TestInfo } from '@playwright/test';
import { expect } from './fixtures.ts';
import { look } from './look.ts';

/** A stroke with the mouse, given as fractions of the sheet. */
async function draw(page: Page, pad: Locator, ...points: [number, number][]) {
  // WebKit does not scroll to an SVG element, so the window is moved, clear of the top bar.
  await pad.evaluate((sheet) =>
    window.scrollBy({ top: sheet.getBoundingClientRect().top - 100, behavior: 'instant' }),
  );
  const box = await pad.boundingBox();
  if (!box) throw new Error('No sheet');
  const at = ([x, y]: [number, number]) => [box.x + x * box.width, box.y + y * box.height] as const;
  const [first = [0, 0], ...rest] = points;
  await page.mouse.move(...at(first));
  await page.mouse.down();
  for (const point of rest) await page.mouse.move(...at(point), { steps: 4 });
  await page.mouse.up();
}

export async function handwriting(page: Page, info: TestInfo) {
  const section = page.getByRole('region', { name: 'Handwriting for today' });
  const pad = (lines: number) =>
    section.getByRole('img', {
      name: `Writing sheet, ${String(lines)} ${lines === 1 ? 'line' : 'lines'} drawn`,
    });
  const shown = (lines: number) =>
    section.getByRole('img', { name: `Today’s handwriting, ${String(lines)} lines` });
  const write = () => section.getByRole('button', { name: 'Write by hand' }).click();
  const status = section.getByRole('status');

  await write();
  await draw(page, pad(0), [0.2, 0.45], [0.5, 0.5], [0.8, 0.45]);
  await draw(page, pad(1), [0.2, 0.55], [0.8, 0.55]);
  await expect(status).toHaveText('Saved');
  // Afterwards it is only read, until writing is asked for again.
  await page.reload();
  await expect(shown(2)).toBeVisible();
  await write();

  await section.getByRole('button', { name: 'Eraser' }).click();
  await draw(page, pad(2), [0.5, 0.53], [0.5, 0.57]);
  await expect(pad(1)).toBeVisible();
  await section.getByRole('button', { name: 'Undo' }).click();
  await expect(pad(2)).toBeVisible();
  await expect(status).toHaveText('Saved');
  await section.getByRole('button', { name: 'Pen' }).click();

  // With the hub out of reach the writing waits on the device, across a reload.
  await page.route('**/api/clinical/save-ink', (route) => route.abort());
  await draw(page, pad(2), [0.3, 0.4], [0.7, 0.4]);
  await expect(status).toHaveText('Not sent yet. Kept on this device.');
  await expect(page.getByText('1 entry is waiting to be sent.')).toBeVisible();
  await look(page, info, 'ink-waiting');
  await page.reload();
  await expect(shown(3)).toBeVisible();
  await page.unroute('**/api/clinical/save-ink');
  await expect(page.getByText('1 entry is waiting to be sent.')).toBeHidden({ timeout: 20_000 });
  await page.reload();
  await expect(shown(3)).toBeVisible();
  await look(page, info, 'ink');
}
