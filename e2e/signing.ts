/**
 * Signing a prescription, printing it, and correcting it with a new version. Run from the patients
 * test, as the doctor.
 */
import type { Page, TestInfo } from '@playwright/test';
import { expect } from './fixtures.ts';
import { look } from './look.ts';

export async function signing(page: Page, info: TestInfo) {
  // Each project's own, as they share one clinic.
  const phone = `+91555070000${String(['desktop-light', 'desktop-dark', 'android-light', 'iphone-dark'].indexOf(info.project.name))}`;
  const name = `Signing ${info.project.name}`;
  const patientId = await page.evaluate(
    async ([fullName, phone]) => {
      const response = await fetch('/api/patients/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          fullName,
          phone,
          sex: 'female',
          dateOfBirth: '1980-01-01',
          dateOfBirthEstimated: false,
          preferredLanguage: 'en',
        }),
      });
      if (!response.ok) throw new Error(String(response.status));
      return ((await response.json()) as { result: { patientId: string } }).result.patientId;
    },
    [name, phone] as const,
  );

  await page.goto(`/#/patients/${patientId}`);
  const script = page.getByRole('region', { name: 'Prescription for today' });
  const search = script.getByRole('combobox', { name: 'Find a medicine' });
  const box = (name: string) => script.getByRole('textbox', { name, exact: true });
  const signedList = script.getByRole('region', { name: 'Signed prescriptions' });
  const sign = script.getByRole('button', { name: 'Sign prescription', exact: true });
  const again = script.getByRole('button', { name: 'Sign as a new version' });
  const confirm = page.getByRole('alertdialog');

  await search.fill('amlodipine 5');
  await expect(script.getByRole('option').first()).toContainText('Amlodipine 5 mg');
  await search.press('Enter');
  await box('When').fill('101');
  await box('When').press('Enter');

  // Nothing is signed with the hub away.
  await page.route('**/api/prescriptions/sign', (route) => route.abort());
  await sign.click();
  await expect(confirm).toContainText(`Sign for ${name}?`);
  await expect(confirm).toContainText('Parts of the safety check did not run.');
  await look(page, info, 'signing-confirm');
  await confirm.getByRole('button', { name: 'Sign prescription' }).click();
  await expect(script.getByRole('alert')).toContainText('the clinic server cannot be reached', {
    ignoreCase: true,
  });
  await expect(signedList).toBeHidden();
  await page.unroute('**/api/prescriptions/sign');

  await sign.click();
  await confirm.getByRole('button', { name: 'Sign prescription' }).click();
  await expect(script.getByText(/^Signed, version 1,/)).toBeVisible();
  await expect(signedList).toContainText('Version 1');
  const summary = page.getByRole('region', { name: 'Patient summary', exact: true });
  await expect(summary.getByRole('list', { name: 'From signed prescriptions' })).toContainText(
    'Amlocor',
  );
  await look(page, info, 'signed');

  // A correction is a new version, and the first stays as it was.
  await script.getByRole('textbox', { name: 'Advice to the patient' }).fill('Less salt');
  await expect(script.getByText('Changed since you signed it.')).toBeVisible();
  await again.click();
  await confirm.getByRole('button', { name: 'Sign as a new version' }).click();
  await expect(script.getByText(/^Signed, version 2,/)).toBeVisible();
  await signedList.getByText('Replaced versions').click();
  await expect(signedList).toContainText('Replaced by a later version');
  await expect(signedList.getByRole('button', { name: /^Print or save as PDF/ })).toHaveCount(1);

  // The print dialog is not a page's to test: what it is given is.
  await page.evaluate(() => {
    window.print = () => undefined;
  });
  await signedList.getByRole('button', { name: /version 2$/ }).click();
  const sheet = page.locator('body > .ck-slip');
  await expect(sheet).toBeHidden();
  await page.emulateMedia({ media: 'print' });
  await expect(sheet).toBeVisible();
  await expect(script).toBeHidden();
  for (const words of [
    name,
    'Female',
    'Registration no.',
    'Amlodipine 5 mg',
    'Morning 1, night 1',
    'Advice: Less salt',
    'Signature',
    'Version 2.',
    'Demonstration data',
  ]) {
    await expect(sheet).toContainText(words);
  }
  await expect(page).toHaveTitle(new RegExp(`^Prescription ${name} .* v2$`));
  await page.screenshot({ path: info.outputPath('prescription-sheet.png'), fullPage: true });
  if (info.project.name.startsWith('desktop')) {
    const pdf = await page.pdf({ format: 'A4', path: info.outputPath('prescription.pdf') });
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
  }
  await page.emulateMedia({ media: 'screen' });

  const advice = script.getByRole('textbox', { name: 'Advice to the patient' });
  await advice.fill('No salt');
  await expect(script.getByRole('status').last()).toHaveText('Saved');
  // Changed on another screen since this one read it: signing is refused, and shows what stands.
  await page.evaluate(
    async ([id]) => {
      const post = (to: string, body: object) =>
        fetch(to, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
          body: JSON.stringify(body),
        }).then(async (response) => {
          if (!response.ok) throw new Error(`${to} ${String(response.status)}`);
          return response.json() as Promise<{ today: string; mine: { advice: string } }>;
        });
      const { today, mine } = await post('/api/prescriptions/read', { patientId: id });
      await post('/api/prescriptions/save', {
        patientId: id,
        date: today,
        seen: mine,
        prescription: { ...mine, advice: 'Walk daily' },
      });
    },
    [patientId] as const,
  );
  await again.click();
  await confirm.getByRole('button', { name: 'Sign as a new version' }).click();
  await expect(script.getByRole('alert')).toContainText('Not signed.');
  await expect(advice).toHaveValue('Walk daily');
}
