/**
 * Billing, with the hub's answers given here: the total and tax shown before issuing, the price
 * list, a price that changed, and the hub out of reach.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';
import { expect, signInAs, test } from './fixtures.ts';

async function look(page: Page, info: TestInfo, name: string) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    for (const [size, viewport] of [
      ['desktop', { width: 1280, height: 800 }],
      ['phone', { width: 390, height: 800 }],
    ] as const) {
      await page.setViewportSize(viewport);
      await page.evaluate(() =>
        Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
      );
      const { violations } = await new AxeBuilder({ page })
        .exclude('[data-base-ui-focus-guard]')
        .analyze();
      expect(violations.map(({ id, help }) => `${id}: ${help}`)).toEqual([]);
      const wider = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(wider, `${name} scrolls sideways on ${size}`).toBe(false);
      await page.screenshot({
        path: info.outputPath(`${name}-${size}-${colorScheme}.png`),
        fullPage: true,
      });
    }
  }
}

const branchId = '019b76da-a800-7000-8000-0000000000b1';
const patientId = '019b76da-a800-7000-8000-0000000000a1';
const dressing = {
  id: '019b76da-a800-7000-8000-0000000000c1',
  name: 'Dressing',
  kind: 'procedure',
  pricePaise: 15_000,
  gstRate: null,
  taxCode: '999312',
  active: true,
};
const peel = {
  ...dressing,
  id: '019b76da-a800-7000-8000-0000000000c2',
  name: 'Cosmetic skin peel',
  pricePaise: 105_000,
  gstRate: 5,
  taxCode: '999722',
};
const patient = {
  id: patientId,
  fullName: 'Asha Pawar',
  phone: '+915550001234',
  sex: 'female',
  dateOfBirth: '1990-04-02',
  dateOfBirthEstimated: false,
  preferredLanguage: 'en',
};
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

/** Answers the reads, and keeps what is written. */
async function hub(page: Page) {
  const state = {
    reachable: true,
    services: [dressing, peel],
    gstin: '27AAAAA0000A1Z2' as string | null,
    bills: [] as object[],
    /** The next issue is refused, as when a price has changed. */
    conflict: false,
    writes: [] as { path: string; body: Record<string, unknown>; key: string }[],
  };
  await page.route('**/api/{billing,patients}/**', async (route) => {
    const request = route.request();
    if (!state.reachable) return route.abort();
    const path = new URL(request.url()).pathname.replace('/api/', '');
    if (path === 'patients/search') {
      return route.fulfill({ json: { patients: [patient], more: false } });
    }
    if (path === 'billing/prices') {
      return route.fulfill({
        json: {
          today,
          services: state.services,
          consultations: [
            {
              doctorId: '019b76da-a800-7000-8000-0000000000d1',
              name: 'Dr. Arjun Deshpande',
              consultationFeePaise: 50_000,
              followUpFeePaise: 20_000,
            },
          ],
          branches: [{ id: branchId, name: 'Kothrud', gstin: state.gstin }],
        },
      });
    }
    if (path === 'billing/day') return route.fulfill({ json: { today, bills: state.bills } });
    const body = request.postDataJSON() as Record<string, unknown>;
    state.writes.push({ path, body, key: request.headers()['idempotency-key'] ?? '' });
    if (path !== 'billing/issue') return route.fulfill({ json: { result: {} } });
    if (state.conflict) {
      state.conflict = false;
      state.services = [{ ...dressing, pricePaise: 18_000 }, peel];
      return route.fulfill({
        status: 409,
        json: { error: { code: 'conflict', message: 'A price has changed.' }, requestId: 'r' },
      });
    }
    const line = {
      description: 'Dressing',
      taxCode: '999312',
      quantity: 2,
      unitPricePaise: 18_000,
      gstRate: null,
      amountPaise: 36_000,
      taxablePaise: 36_000,
      cgstPaise: 0,
      sgstPaise: 0,
    };
    state.bills = [
      {
        id: '019b76da-a800-7000-8000-0000000000e1',
        number: '4KH/2627-00001',
        date: today,
        issuedAt: new Date().toISOString(),
        patientId,
        document: 'bill-of-supply',
        lines: [line],
        sheet: {
          clinicName: 'Sahyadri Family Clinic',
          branch: {
            name: 'Kothrud',
            address: '12 Example Lane',
            city: 'Pune',
            state: 'Maharashtra',
            pinCode: '411038',
            phone: '02000000000',
          },
          gstin: state.gstin,
          patientName: patient.fullName,
        },
        totalPaise: 36_000,
        taxablePaise: 36_000,
        cgstPaise: 0,
        sgstPaise: 0,
        issuedBy: 'Sunita Jadhav',
      },
    ];
    return route.fulfill({ json: { result: { billId: 'e1', number: '4KH/2627-00001' } } });
  });
  return state;
}

test('the desk raises a bill, seeing the tax before it is issued', async ({ page }, info) => {
  test.slow();
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  await page.goto('/#/billing');
  await expect(page.getByText('No bills on this date.')).toBeVisible();
  await page.getByRole('button', { name: 'New bill' }).click();
  await page.getByLabel('Patient’s name or phone number').fill('Asha');
  await page.getByRole('button', { name: 'Find' }).click();
  await page.getByRole('button', { name: /Asha Pawar/ }).click();

  const form = page.getByRole('form', { name: 'New bill for Asha Pawar' });
  await form.getByLabel('Add an item').selectOption({ label: 'Dressing · ₹150' });
  await form.getByLabel('Add an item').selectOption({ label: 'Cosmetic skin peel · ₹1,050' });
  // ₹1,050 with 5% inside it is ₹1,000 and ₹25 each of CGST and SGST.
  await expect(form.getByText('Value before tax ₹1,150 · CGST ₹25 · SGST ₹25')).toBeVisible();
  await expect(form.getByRole('status')).toHaveText('₹1,200');
  await expect(form.getByText('Invoice-cum-bill of supply')).toBeVisible();
  await look(page, info, 'new-bill');

  await form.getByRole('button', { name: 'Remove Cosmetic skin peel' }).click();
  await form.getByLabel('Quantity of Dressing').fill('2');
  await expect(form.getByRole('status')).toHaveText('₹300');

  state.reachable = false;
  await form.getByRole('button', { name: 'Issue bill' }).click();
  await expect(form.getByRole('alert')).toContainText('did not answer');
  await expect(form.getByLabel('Quantity of Dressing')).toHaveValue('2');

  // A price changed meanwhile: the new one is shown and nothing is billed unseen.
  state.reachable = true;
  state.conflict = true;
  await form.getByRole('button', { name: 'Issue bill' }).click();
  await expect(form.getByRole('alert')).toContainText('changed');
  await expect(form.getByRole('status')).toHaveText('₹360');
  await form.getByRole('button', { name: 'Issue bill' }).click();

  await expect(page.getByText('Bill 4KH/2627-00001 issued.')).toBeVisible();
  await expect(page.getByText('Bills: 1 · Total billed: ₹360')).toBeVisible();
  expect(state.writes.at(-1)?.body).toEqual({
    patientId,
    branchId,
    lines: [{ kind: 'service', serviceId: dressing.id, quantity: 2, pricePaise: 18_000 }],
  });
  await page.getByText('4KH/2627-00001', { exact: true }).click();
  await expect(page.getByText('Bill of supply', { exact: false })).toBeVisible();
  await look(page, info, 'day-bills');

  // The desk reads the price list and cannot change it.
  await page.getByRole('tab', { name: 'Price list' }).click();
  await expect(page.getByRole('list', { name: 'Price list' })).toContainText('Dressing');
  await expect(page.getByRole('button', { name: 'Add item' })).toHaveCount(0);
});

test('the owner keeps the price list and the GSTIN', async ({ page }, info) => {
  test.slow();
  const state = await hub(page);
  await page.goto('/#/billing');
  await page.getByRole('tab', { name: 'Price list' }).click();
  const form = page.getByRole('form', { name: 'Add item' });
  await form.getByRole('button', { name: 'Add item' }).click();
  await expect(form.getByText('Enter a name of at least two letters.')).toBeVisible();
  expect(state.writes).toEqual([]);

  await form.getByLabel(/^Item name/).fill('Suture removal');
  await form.getByLabel(/^Price/).fill('250.50');
  await look(page, info, 'price-list');
  await form.getByRole('button', { name: 'Add item' }).click();
  await expect.poll(() => state.writes.length).toBe(1);
  expect(state.writes[0]?.body).toEqual({
    name: 'Suture removal',
    kind: 'procedure',
    pricePaise: 25_050,
    gstRate: null,
    taxCode: null,
    active: true,
  });

  const gstin = page.getByLabel('GSTIN of Kothrud');
  await gstin.fill('27AAAAA0000A1Z9');
  await page.getByRole('button', { name: 'Save GSTIN of Kothrud' }).click();
  await expect(page.getByText('That is not a valid GSTIN.')).toBeVisible();
  await gstin.fill('');
  await page.getByRole('button', { name: 'Save GSTIN of Kothrud' }).click();
  await expect.poll(() => state.writes.length).toBe(2);
  expect(state.writes[1]?.body).toEqual({ branchId, gstin: null });
});
