/**
 * Vital signs of a child: recorded, placed on the growth chart, struck out when wrong, and kept on
 * the device while the hub is out of reach. Run from the patients test, as the doctor.
 */
import type { Page, TestInfo } from '@playwright/test';
import { expect } from './fixtures.ts';
import { look } from './look.ts';

export async function vitals(page: Page, info: TestInfo) {
  // Each project's own, as they share one clinic.
  const phone = `+91555070010${String(['desktop-light', 'desktop-dark', 'android-light', 'iphone-dark'].indexOf(info.project.name))}`;
  const patientId = await page.evaluate(
    async ([fullName, phone]) => {
      const post = async (path: string, body: object) => {
        const response = await fetch(path, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
          body: JSON.stringify(body),
        });
        if (!response.ok) throw new Error(String(response.status));
        return ((await response.json()) as { result: { patientId: string } }).result;
      };
      const day = (ago: number) => new Date(Date.now() - ago * 86_400_000);
      const { patientId } = await post('/api/patients/register', {
        fullName,
        phone,
        sex: 'female',
        dateOfBirth: day(3 * 365)
          .toISOString()
          .slice(0, 10),
        dateOfBirthEstimated: false,
        preferredLanguage: 'en',
      });
      for (const [ago, weightKg, heightCm] of [
        [25, 13.2, 93],
        [12, 13.5, 93.5],
      ] as const) {
        await post('/api/vitals/record', {
          patientId,
          takenAt: day(ago).toISOString(),
          weightKg,
          heightCm,
          systolic: 96,
          diastolic: 60,
        });
      }
      return patientId;
    },
    [`Vitals ${info.project.name}`, phone] as const,
  );

  await page.goto(`/#/patients/${patientId}`);
  const section = page.getByRole('region', { name: 'Vital signs', exact: true });
  const latest = section.getByRole('list', { name: 'Latest readings' });
  const dialog = page.getByRole('dialog', { name: 'Record vitals' });
  const record = async () => {
    await section.getByRole('button', { name: 'Record vitals' }).click();
    await expect(dialog).toBeVisible();
  };
  await expect(latest.getByText('Weight 13.5 kg')).toBeVisible();

  // A slip of the finger is refused before anything is kept.
  await record();
  await dialog.getByLabel('Weight (kg)').fill('1400');
  await dialog.getByLabel('Blood pressure, upper (mmHg)').fill('96');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('Enter a number from 0.3 to 350.')).toBeVisible();
  await expect(dialog.getByText('Enter both blood pressure numbers.')).toBeVisible();
  await look(page, info, 'vitals-form');
  await dialog.getByLabel('Blood pressure, upper (mmHg)').fill('');
  await dialog.getByLabel('Weight (kg)').fill('31');
  await dialog.getByLabel('Temperature (°F)').fill('99.4');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(latest.getByText('Weight 31 kg')).toBeVisible();

  const growth = section.getByRole('region', { name: 'Growth chart' });
  await expect(growth.getByText('Latest: More than 3 SD above the median')).toBeVisible();

  // The wrong weight is struck out, and the one before it stands.
  await section.locator('summary').filter({ hasText: 'All readings' }).click();
  await section
    .getByRole('button', { name: /^Remove the reading of/ })
    .first()
    .click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
  await expect(latest.getByText('Weight 13.5 kg')).toBeVisible();
  await expect(growth.getByText(/^Latest: Percentile \d+$/)).toBeVisible();
  await growth.getByRole('img').focus();
  await page.keyboard.press('End');
  await expect(growth.getByText('35 months')).toBeVisible();
  await look(page, info, 'vitals');
  await growth.getByRole('button', { name: 'Show as table' }).click();
  await expect(growth.getByRole('row')).toHaveCount(3);

  // With the hub out of reach the reading waits on the device, across a reload.
  await page.route('**/api/vitals/record', (route) => route.abort());
  await record();
  await dialog.getByLabel('Pulse (per minute)').fill('104');
  await dialog.getByRole('button', { name: 'Save' }).click();
  const waiting = section.getByRole('list', { name: 'Not yet sent' });
  await expect(waiting.getByText(/Pulse 104 per minute/)).toBeVisible();
  await page.reload();
  await expect(waiting.getByText(/Pulse 104 per minute/)).toBeVisible();
  await look(page, info, 'vitals-waiting');
  await page.unroute('**/api/vitals/record');
  await expect(waiting).toBeHidden({ timeout: 20_000 });
  await expect(latest.getByText('Pulse 104 per minute')).toBeVisible();
}
