/**
 * Prescribing with a tap: the last prescription again, a template saved and used with the hub away,
 * and a usual medicine filled in for an adult but not for a child. Run from the patients test, as
 * the doctor.
 */
import type { Page, TestInfo } from '@playwright/test';
import { expect } from './fixtures.ts';
import { look } from './look.ts';

/** As the app itself would send it. */
const write = (page: Page, path: string, body: object) =>
  page.evaluate(
    async ([to, sent]) => {
      const response = await fetch(to, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
        body: sent,
      });
      if (!response.ok) throw new Error(`${to} ${String(response.status)}`);
      return ((await response.json()) as { result: { patientId: string } }).result;
    },
    [path, JSON.stringify(body)] as const,
  );

export async function quickPrescribing(page: Page, info: TestInfo) {
  // Each project's own, as they share one clinic.
  const iphone = info.project.name.startsWith('iphone');
  const tag = iphone ? 'Phone' : 'Desk';
  const brand = `Quickol ${tag}`;
  const name = `Fever ${tag}`;
  const yesterday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
    new Date(Date.now() - 86_400_000),
  );
  const line = {
    id: '01900000-0000-7000-8000-000000000001',
    brand,
    salts: [],
    form: null,
    dose: '1 tablet',
    frequency: '1-0-1',
    food: 'after_food',
    duration: { count: 3, unit: 'days' },
    instructions: '',
  };

  const register = async (number: number, age: number) =>
    (
      await write(page, '/api/patients/register', {
        fullName: `Quick ${tag} ${String(number)}`,
        phone: `+9155505${iphone ? '1' : '0'}000${String(number)}`,
        sex: 'female',
        dateOfBirth: `${String(Number(yesterday.slice(0, 4)) - age)}-01-01`,
        dateOfBirthEstimated: true,
        preferredLanguage: 'en',
      })
    ).patientId;
  const adult = await register(1, 40);
  const child = await register(2, 8);
  // Twice, which makes it a usual medicine.
  for (const patientId of [adult, await register(3, 50)]) {
    await write(page, '/api/prescriptions/save', {
      patientId,
      date: yesterday,
      seen: { items: [], advice: '' },
      prescription: { items: [line], advice: 'Rest well' },
    });
  }

  const script = page.getByRole('region', { name: 'Prescription for today' });
  const quick = script.getByRole('group', { name: 'Quick add' });
  const lines = script.getByRole('list', { name: 'Medicines prescribed' }).getByRole('listitem');
  const advice = script.getByRole('textbox', { name: 'Advice to the patient' });
  const dose = script.getByRole('textbox', { name: 'Dose each time', exact: true });
  const usual = quick.getByRole('button', { name: brand });
  const remove = script.getByRole('button', { name: `Remove ${brand}` });

  await page.goto(`/#/patients/${adult}`);
  await quick.getByRole('button', { name: 'Repeat last prescription' }).click();
  await expect(lines).toHaveCount(1);
  await expect(lines.first()).toContainText('1-0-1 (Morning 1, night 1) · After food · 3 days');
  await expect(advice).toHaveValue('Rest well');
  await expect(script.getByText('1 medicine added. Check each dose')).toBeVisible();
  await script.getByRole('button', { name: 'Undo' }).click();
  await expect(lines).toHaveCount(0);
  await expect(advice).toHaveValue('');
  await quick.getByRole('button', { name: 'Repeat last prescription' }).click();

  await script.getByText('Save or remove templates').click();
  await script.getByRole('textbox', { name: 'Template name' }).fill(name);
  await script.getByRole('button', { name: 'Save as template' }).click();
  const template = quick.getByRole('button', { name });
  await expect(template).toBeVisible();
  await look(page, info, 'prescription-quick');
  await remove.click();
  await expect(script.getByRole('status').last()).toHaveText('Saved');

  // What was loaded is kept on the device, for when the hub does not answer.
  await page.route('**/api/prescriptions/habits', (route) => route.abort());
  await page.reload();
  await expect(quick.getByText('were loaded earlier')).toBeVisible();
  await template.click();
  await expect(lines).toHaveCount(1);
  await look(page, info, 'prescription-quick-kept');
  await page.unroute('**/api/prescriptions/habits');
  await quick.getByRole('button', { name: 'Load it' }).click();
  await expect(quick.getByText('were loaded earlier')).toBeHidden();

  // A usual medicine comes filled in, and Enter adds it as it is.
  await remove.click();
  await usual.click();
  await expect(dose).toHaveValue('1 tablet');
  await expect(script.getByText('Filled as you usually write it.')).toBeVisible();
  await look(page, info, 'prescription-usual');
  await dose.press('Enter');
  await expect(lines).toHaveCount(1);
  await expect(script.getByRole('status').last()).toHaveText('Saved');

  await script.getByText('Save or remove templates').click();
  await script.getByRole('button', { name: `Remove template ${name}` }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
  await expect(template).toBeHidden();

  await page.goto(`/#/patients/${child}`);
  await expect(quick.getByText('usual doses are not filled in')).toBeVisible();
  await usual.click();
  await expect(dose).toHaveValue('');
  await dose.press('Escape');
}
