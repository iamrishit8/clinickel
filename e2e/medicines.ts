/**
 * The medicine catalogue on the Consultations screen: found with the spelling wrong, added to by
 * the clinic and taken off again, and honest when the hub is out of reach. Run from the patients
 * test, as the doctor.
 */
import type { Page, TestInfo } from '@playwright/test';
import { expect } from './fixtures.ts';
import { look } from './look.ts';

export async function medicineCatalogue(page: Page, info: TestInfo) {
  // Each project's own, as they share one clinic.
  const brand = info.project.name.startsWith('iphone') ? 'Testopan' : 'Demovance';
  await page.goto('/#/consultations');
  await expect(page.getByText(/Invented demonstration medicines/)).toBeVisible();
  const box = page.getByRole('combobox', { name: 'Find a medicine' });
  const options = page.getByRole('option');
  const picked = page.getByRole('group', { name: 'Chosen medicine' });

  // A guess is offered and marked, and Enter alone does not take it.
  await box.fill('parasetamol 650');
  await expect(options.first()).toContainText('Paracetamol 650 mg');
  await expect(options.first()).toContainText('Spelt differently. Check the name.');
  await look(page, info, 'medicine-search');
  await box.press('Enter');
  await expect(picked).toBeHidden();
  await box.press('ArrowDown');
  await box.press('Enter');
  await expect(picked).toContainText('Paracetamol 650 mg');

  // Spelt right, Enter takes the first.
  await box.fill('amlodipine 5');
  await expect(options.first()).toContainText('Amlodipine 5 mg');
  await box.press('Enter');
  await expect(picked).toContainText('Amlocor');

  await page.getByRole('button', { name: 'Add a medicine' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a medicine' });
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('Enter what is in it.')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Brand name' }).fill(brand);
  await dialog.getByRole('textbox', { name: 'Salt 1' }).fill('Nimesulide');
  await dialog.getByRole('textbox', { name: 'Strength 1' }).fill('100 mg');
  await dialog.getByRole('button', { name: 'Add another salt' }).click();
  await dialog.getByRole('textbox', { name: 'Salt 2' }).fill('Serratiopeptidase');
  await dialog.getByRole('combobox', { name: 'Form' }).selectOption('tablet');
  await look(page, info, 'medicine-add');

  // With the hub out of reach nothing is claimed saved, and what was typed stays.
  await page.route('**/api/medicines/**', (route) => route.abort());
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Not saved');
  await page.unroute('**/api/medicines/**');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();

  const own = page.getByRole('list', { name: 'Added by your clinic' });
  await expect(own).toContainText(brand);
  await box.fill(brand.toLowerCase());
  await expect(options.first()).toContainText('Nimesulide 100 mg + Serratiopeptidase');
  await box.press('Escape');

  await page.route('**/api/medicines/search', (route) => route.abort());
  await box.fill('cetirizine');
  await expect(page.getByText(/medicines cannot be searched/).first()).toBeVisible();
  await expect(options).toHaveCount(0);
  await look(page, info, 'medicine-unreachable');
  await page.unroute('**/api/medicines/search');
  await box.press('Escape');
  await box.fill('');

  await look(page, info, 'medicine-catalogue');
  await page.getByRole('button', { name: `Remove ${brand}` }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
  await expect(own.getByText(brand)).toBeHidden();
  await box.fill(brand.toLowerCase());
  await expect(page.getByText(/No medicine in the catalogue matches/).first()).toBeVisible();
  await box.press('Escape');
}
