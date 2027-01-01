/**
 * The safety check beside the prescription: a severe warning and the reason given for it, an
 * allergy recorded while writing, and no claim of safety with the hub away. Run from the patients
 * test, as the doctor.
 */
import type { Page, TestInfo } from '@playwright/test';
import { expect } from './fixtures.ts';
import { look } from './look.ts';

export async function safetyCheck(page: Page, info: TestInfo) {
  // Each project's own, as they share one clinic.
  const iphone = info.project.name.startsWith('iphone');
  const patientId = await page.evaluate(
    async ([name, phone]) => {
      const send = async (path: string, body: object) => {
        const response = await fetch(path, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
          body: JSON.stringify(body),
        });
        if (!response.ok) throw new Error(`${path} ${String(response.status)}`);
        return ((await response.json()) as { result: { patientId: string } }).result;
      };
      const { patientId } = await send('/api/patients/register', {
        fullName: name,
        phone,
        sex: 'female',
        dateOfBirth: '1980-01-01',
        dateOfBirthEstimated: false,
        preferredLanguage: 'en',
      });
      await send('/api/clinical/add', {
        patientId,
        kind: 'allergy',
        name: 'Penicillin',
        note: null,
      });
      return patientId;
    },
    [`Safety ${iphone ? 'Phone' : 'Desk'}`, `+91555060000${iphone ? '1' : '0'}`] as const,
  );

  await page.goto(`/#/patients/${patientId}`);
  const script = page.getByRole('region', { name: 'Prescription for today' });
  const safety = script.getByRole('region', { name: 'Safety check' });
  const search = script.getByRole('combobox', { name: 'Find a medicine' });
  const box = (name: string) => script.getByRole('textbox', { name, exact: true });
  const warnings = safety.getByRole('list', { name: 'Safety warnings' }).getByRole('listitem');

  await search.fill('moxilin 500');
  await expect(script.getByRole('option').first()).toContainText('Amoxicillin 500 mg');
  await search.press('Enter');
  await box('When').fill('101');
  await box('When').press('Enter');
  await expect(warnings).toHaveCount(1);
  await expect(warnings.first()).toContainText('Severe');
  await expect(warnings.first()).toContainText('Allergy: Penicillin');
  await expect(safety).toContainText('Demonstration data. Not for real prescribing.');
  await expect(safety.getByText('Not checked')).toBeHidden();
  await look(page, info, 'safety-warning');

  await safety.getByRole('textbox', { name: 'Reason for prescribing anyway' }).fill('Tolerated it');
  await safety.getByRole('button', { name: 'Record reason' }).click();
  await expect(script.getByRole('status').last()).toHaveText('Saved');
  await page.reload();
  await expect(safety).toContainText('Prescribed anyway: Tolerated it');

  // Recorded on the same page, and looked at again without being asked.
  const summary = page.getByRole('region', { name: 'Patient summary', exact: true });
  await summary.getByRole('button', { name: 'Add allergy' }).click();
  const dialog = page.getByRole('dialog').filter({ has: page.getByRole('heading') });
  await dialog.getByLabel(/^Allergic to/).fill('Dust');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(safety).toContainText('Allergy not recognised: Dust');
  await look(page, info, 'safety-not-checked');

  await page.route('**/api/prescriptions/check', (route) => route.abort());
  await script.getByRole('button', { name: 'Remove Moxilin' }).click();
  await search.fill('amlodipine 5');
  await expect(script.getByRole('option').first()).toContainText('Amlodipine 5 mg');
  await search.press('Enter');
  await box('When').fill('101');
  await box('When').press('Enter');
  await expect(safety).toContainText('Not checked');
  await expect(safety).toContainText('The safety check needs the clinic server.');
  await expect(safety.getByText('No warnings found')).toBeHidden();
  await look(page, info, 'safety-unreached');
  await page.unroute('**/api/prescriptions/check');
  await safety.getByRole('button', { name: 'Check again' }).click();
  await expect(safety).toContainText('Checked with: Demonstration data');
}
