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
    payments: [] as Record<string, unknown>[],
    held: 0,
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
          branches: [
            { id: branchId, name: 'Kothrud', gstin: state.gstin, upiId: 'clinic@example' },
          ],
        },
      });
    }
    if (path === 'billing/day') {
      return route.fulfill({
        json: {
          today,
          bills: state.bills,
          collected: { cash: 0, upi: 0, card: 0 },
          toVerify: state.payments.filter((one) => one['state'] === 'to-verify'),
        },
      });
    }
    if (path === 'billing/patient') {
      return route.fulfill({
        json: { today, bills: state.bills, advanceHeldPaise: state.held, advances: [] },
      });
    }
    if (path === 'billing/upi/code') {
      return route.fulfill({
        json: {
          upiRequest: 'CK0123456789ABCDEF0123',
          link: 'upi://pay?pa=clinic@example&am=100.00&cu=INR',
          confirms: true,
        },
      });
    }
    if (path === 'billing/upi/status') return route.fulfill({ json: { status: 'unpaid' } });
    const body = request.postDataJSON() as Record<string, unknown>;
    state.writes.push({ path, body, key: request.headers()['idempotency-key'] ?? '' });
    if (path === 'billing/payment-check') {
      for (const one of state.payments) one['state'] = 'received';
      return route.fulfill({ json: { result: {} } });
    }
    if (path === 'billing/pay') {
      const parts = body['parts'] as { method: string; amountPaise: number }[];
      const paid = parts.map((part, index) => ({
        id: `019b76da-a800-7000-8000-0000000000f${String(index)}`,
        patientId,
        patientName: patient.fullName,
        billId: '019b76da-a800-7000-8000-0000000000e1',
        billNumber: '4KH/2627-00001',
        method: part.method,
        amountPaise: part.amountPaise,
        reference: null,
        state: part.method === 'upi' ? 'to-verify' : 'received',
        date: today,
        receivedAt: new Date().toISOString(),
        receivedBy: 'Sunita Jadhav',
      }));
      state.payments = paid;
      state.bills = state.bills.map((bill) => ({
        ...bill,
        payments: paid,
        standing: {
          paidPaise: 36_000,
          advanceUsedPaise: 5_000,
          toVerifyPaise: 11_000,
          duePaise: 0,
          overpaidPaise: 0,
        },
      }));
      return route.fulfill({ json: { result: { paymentIds: [], toVerifyPaise: 11_000 } } });
    }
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
        branchId,
        standing: {
          paidPaise: 0,
          advanceUsedPaise: 0,
          toVerifyPaise: 0,
          duePaise: 36_000,
          overpaidPaise: 0,
        },
        payments: [],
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
  expect(state.writes.find((one) => one.path === 'billing/issue')?.body).toBeDefined();
  expect(state.writes.at(-1)?.body).toEqual({
    patientId,
    branchId,
    lines: [{ kind: 'service', serviceId: dressing.id, quantity: 2, pricePaise: 18_000 }],
  });
  // The bill just issued is open, ready for its payment.
  await expect(page.getByText('Bill of supply', { exact: false })).toBeVisible();
  await look(page, info, 'day-bills');

  // A split payment: advance, cash and UPI with a QR code.
  state.held = 5_000;
  await page.getByRole('button', { name: 'Take payment' }).click();
  const paying = page.getByRole('form', { name: 'Payment for 4KH/2627-00001' });
  await paying.getByLabel(/^From advance/).fill('50');
  await paying.getByLabel('Cash (₹)').fill('200');
  await paying.getByLabel('UPI (₹)').fill('500');
  await expect(paying.getByRole('alert')).toContainText('more than the ₹360 due');
  await paying.getByLabel('UPI (₹)').fill('');
  await paying.getByRole('button', { name: 'All ₹110 as UPI' }).click();
  await paying.getByRole('button', { name: 'Show UPI QR code' }).click();
  await expect(paying.getByRole('img', { name: 'UPI QR code for ₹110' })).toBeVisible();
  await paying.getByRole('button', { name: 'Check if paid' }).click();
  await expect(paying.getByRole('status')).toHaveText('Not paid yet.');
  await look(page, info, 'payment');

  state.reachable = false;
  await paying.getByRole('button', { name: 'Record ₹360' }).click();
  await expect(paying.getByRole('alert')).toContainText('did not answer');
  state.reachable = true;
  await paying.getByRole('button', { name: 'Record ₹360' }).click();
  await expect(page.getByText('UPI ₹110 is still to be verified.')).toBeVisible();
  expect(state.writes.at(-1)?.body).toEqual({
    patientId,
    branchId,
    billId: '019b76da-a800-7000-8000-0000000000e1',
    parts: [
      { method: 'cash', amountPaise: 20_000 },
      { method: 'upi', amountPaise: 11_000, upiRequest: 'CK0123456789ABCDEF0123' },
    ],
    fromAdvancePaise: 5_000,
  });

  const unseen = page.getByRole('region', { name: 'UPI payments to verify' });
  await look(page, info, 'to-verify');
  await unseen.getByRole('button', { name: 'Money arrived: ₹110' }).click();
  await expect(unseen).toHaveCount(0);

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
