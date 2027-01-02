/**
 * Phase 5's exit test: a repeat patient's prescription, from opening the record to signed, in under
 * 30 seconds. Run from the patients test, as the doctor. It times the app and counts the taps; it
 * cannot time a doctor reading what they sign.
 */
import type { Page, TestInfo } from '@playwright/test';
import { expect } from './fixtures.ts';

const LIMIT_MS = 30_000;

/** A patient seen yesterday, with two medicines signed for then. */
const seenYesterday = (page: Page, fullName: string, phone: string) =>
  page.evaluate(
    async ([fullName, phone]) => {
      const post = async <T>(to: string, body: object) => {
        const response = await fetch(to, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
          body: JSON.stringify(body),
        });
        if (!response.ok) throw new Error(`${to} ${String(response.status)}`);
        return (await response.json()) as T;
      };
      const { result } = await post<{ result: { patientId: string } }>('/api/patients/register', {
        fullName,
        phone,
        sex: 'female',
        dateOfBirth: '1975-01-01',
        dateOfBirthEstimated: false,
        preferredLanguage: 'en',
      });
      const { patientId } = result;
      await post('/api/clinical/add', { patientId, kind: 'no_known_allergies' });
      const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
        new Date(Date.now() - 86_400_000),
      );
      const items = ['Paracetamol', 'Cetirizine'].map((name, index) => ({
        id: `01900000-0000-7000-8000-00000000001${String(index)}`,
        brand: null,
        salts: [{ name, strength: index === 0 ? '500 mg' : '10 mg' }],
        form: 'tablet',
        dose: '1 tablet',
        frequency: '1-0-1',
        food: 'after_food',
        duration: { count: 5, unit: 'days' },
        instructions: '',
      }));
      const prescription = { items, advice: 'Rest well' };
      await post('/api/prescriptions/save', {
        patientId,
        date,
        seen: { items: [], advice: '' },
        prescription,
      });
      await post('/api/prescriptions/sign', {
        patientId,
        date,
        prescription,
        checked: ['database_stale:'],
      });
      return patientId;
    },
    [fullName, phone] as const,
  );

export async function repeatPatient(page: Page, info: TestInfo) {
  const project = ['desktop-light', 'desktop-dark', 'android-light', 'iphone-dark'].indexOf(
    info.project.name,
  );
  const name = `Repeat ${info.project.name}`;
  const patientId = await seenYesterday(page, name, `+91555080000${String(project)}`);
  const script = page.getByRole('region', { name: 'Prescription for today' });

  const from = Date.now();
  await page.goto(`/#/patients/${patientId}`);
  // Three taps: repeat, sign, confirm.
  await script.getByRole('button', { name: 'Repeat last prescription' }).click();
  await script.getByRole('button', { name: 'Sign prescription', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sign prescription' }).click();
  await expect(script.getByText(/^Signed, version 1,/)).toBeVisible();
  const took = Date.now() - from;

  info.annotations.push({ type: 'repeat prescription', description: `${String(took)} ms` });
  console.log(`Repeat prescription, ${info.project.name}: ${String(took)} ms`);
  expect(took).toBeLessThan(LIMIT_MS);
}
