/**
 * Today's visit note: saved as it is typed, kept on the device while the hub is out of reach, and
 * never written over a change made elsewhere. Run from the patients test, as the doctor.
 */
import type { Page, TestInfo } from '@playwright/test';
import { expect } from './fixtures.ts';
import { look } from './look.ts';

export async function visitNotes(page: Page, info: TestInfo) {
  const note = page.getByRole('region', { name: 'Visit note for today' });
  const field = (name: string) => note.getByRole('textbox', { name });
  const status = note.getByRole('status');

  await field('Complaints').fill('Fever for two days');
  await field('Diagnosis').fill('Viral fever');
  await expect(status).toHaveText('Saved');
  await page.reload();
  await expect(field('Complaints')).toHaveValue('Fever for two days');
  await expect(field('Diagnosis')).toHaveValue('Viral fever');

  // With the hub out of reach the note waits on the device, across a reload.
  await page.route('**/api/clinical/save-note', (route) => route.abort());
  await field('Plan').fill('Rest and fluids');
  await expect(status).toHaveText('Not sent yet. Kept on this device.');
  await expect(page.getByText('1 entry is waiting to be sent.')).toBeVisible();
  await look(page, info, 'note-waiting');
  await page.reload();
  await expect(field('Plan')).toHaveValue('Rest and fluids');
  await page.unroute('**/api/clinical/save-note');
  await field('Plan').press('End');
  await field('Plan').blur();
  await expect(page.getByText('1 entry is waiting to be sent.')).toBeHidden({ timeout: 20_000 });
  await page.reload();
  await expect(field('Plan')).toHaveValue('Rest and fluids');

  // The same section changed on another screen.
  const other = await page.context().newPage();
  await other.goto(page.url());
  const theirs = other.getByRole('region', { name: 'Visit note for today' });
  await theirs.getByRole('textbox', { name: 'Plan' }).fill('Admit');
  await expect(theirs.getByRole('status')).toHaveText('Saved');
  await other.close();
  await field('Plan').fill('Review in three days');
  await expect(note.getByText('This note was changed somewhere else.')).toBeVisible();
  await expect(note.getByText('Admit')).toBeVisible();
  await look(page, info, 'note-clash');
  await note.getByRole('button', { name: 'Keep what I typed' }).click();
  await expect(status).toHaveText('Saved');
  await page.reload();
  await expect(field('Plan')).toHaveValue('Review in three days');
  await look(page, info, 'note');
}
