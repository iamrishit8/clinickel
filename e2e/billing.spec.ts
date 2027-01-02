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

/** A day with ₹500 of cash taken, and ₹2,000 left by the last count. */
function cashDay({
  opening,
  counts,
}: {
  opening: number | null;
  counts: { counted: number; reason: string | null }[];
}) {
  const expected = opening === null ? null : opening + 50_000;
  return {
    today,
    date: today,
    drawers: [
      {
        branchId,
        name: 'Kothrud',
        opening:
          opening === null
            ? null
            : {
                openingPaise: opening,
                carriedPaise: 200_000,
                reason: null,
                recordedBy: 'Sunita Jadhav',
                recordedAt: new Date().toISOString(),
              },
        carriedPaise: 200_000,
        receivedPaise: 50_000,
        returnedPaise: 0,
        paidOutPaise: 0,
        paidOut: [],
        expectedPaise: expected,
        counts: counts.map((one, index) => ({
          id: `019b76da-a800-7000-8000-00000000009${String(counts.length - index)}`,
          branchId,
          date: today,
          openingPaise: opening,
          receivedPaise: 50_000,
          returnedPaise: 0,
          paidOutPaise: 0,
          expectedPaise: expected,
          countedPaise: one.counted,
          differencePaise: one.counted - (expected ?? 0),
          reason: one.reason,
          countedBy: 'Sunita Jadhav',
          countedAt: new Date().toISOString(),
        })),
        changedSinceCount: false,
      },
    ],
    earlier: [],
  };
}

/** Answers the reads, and keeps what is written. */
async function hub(page: Page) {
  const state = {
    reachable: true,
    services: [dressing, peel],
    gstin: '27AAAAA0000A1Z2' as string | null,
    bills: [] as object[],
    payments: [] as Record<string, unknown>[],
    held: 0,
    limit: 100,
    cash: {
      opening: null as number | null,
      counts: [] as { counted: number; reason: string | null }[],
    },
    discounts: [] as Record<string, unknown>[],
    /** The next issue is refused, as when a price has changed. */
    conflict: false,
    writes: [] as { path: string; body: Record<string, unknown>; key: string }[],
  };
  await page.route('**/api/identity/setup', (route) =>
    route.fulfill({
      json: {
        hours: [],
        doctors: [],
        schedules: [],
        letterhead: { tagline: 'Family medicine for all ages', logo: null },
      },
    }),
  );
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
          discountLimitPercent: state.limit,
          discountLimits: [{ role: 'receptionist', maxPercent: 10 }],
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
          refunds: [],
        },
      });
    }
    if (path === 'billing/patient') {
      return route.fulfill({
        json: {
          today,
          bills: state.bills,
          advanceHeldPaise: state.held,
          refundablePaise: state.held,
          advances: [],
          refunds: [],
        },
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
    if (path === 'billing/cash') {
      return route.fulfill({ json: cashDay(state.cash) });
    }
    if (path === 'billing/expenses/record') {
      const body = request.postDataJSON() as Record<string, number | string>;
      state.writes.push({ path, body, key: request.headers()['idempotency-key'] ?? '' });
      return route.fulfill({ json: { result: {} } });
    }
    if (path === 'billing/cash/open' || path === 'billing/cash/count') {
      const body = request.postDataJSON() as Record<string, number | string>;
      state.writes.push({ path, body, key: request.headers()['idempotency-key'] ?? '' });
      if (path === 'billing/cash/open') state.cash.opening = Number(body['openingPaise']);
      else {
        state.cash.counts.unshift({
          counted: Number(body['countedPaise']),
          reason: typeof body['reason'] === 'string' ? body['reason'] : null,
        });
      }
      return route.fulfill({ json: { result: { branchId } } });
    }
    if (path === 'billing/discounts/waiting') {
      const count = (wanted: string) =>
        state.discounts.filter((one) => one['state'] === wanted).length;
      return route.fulfill({
        json: {
          waiting: count('waiting'),
          approved: count('approved'),
          refused: count('refused'),
          billed: count('billed'),
        },
      });
    }
    if (path === 'billing/discounts') {
      return route.fulfill({ json: { requests: state.discounts } });
    }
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
        mayStrike: true,
        struckReason: null,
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
        creditNote: null,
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

const owed = {
  id: '019b76da-a800-7000-8000-0000000000e2',
  number: '4KH/2627-00002',
  date: today,
  issuedAt: new Date().toISOString(),
  patientId,
  branchId,
  document: 'bill',
  lines: [
    {
      description: 'Dressing',
      taxCode: null,
      quantity: 1,
      unitPricePaise: 60_000,
      gstRate: null,
      amountPaise: 60_000,
      taxablePaise: 60_000,
      cgstPaise: 0,
      sgstPaise: 0,
    },
  ],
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
    gstin: null,
    patientName: patient.fullName,
  },
  totalPaise: 60_000,
  taxablePaise: 60_000,
  cgstPaise: 0,
  sgstPaise: 0,
  issuedBy: 'Sunita Jadhav',
  creditNote: null,
  standing: {
    paidPaise: 10_000,
    advanceUsedPaise: 0,
    toVerifyPaise: 0,
    duePaise: 50_000,
    overpaidPaise: 0,
  },
  payments: [
    {
      id: '019b76da-a800-7000-8000-0000000000f9',
      patientId,
      patientName: patient.fullName,
      billId: '019b76da-a800-7000-8000-0000000000e2',
      billNumber: '4KH/2627-00002',
      method: 'cash',
      amountPaise: 10_000,
      reference: null,
      state: 'received',
      date: today,
      receivedAt: new Date().toISOString(),
      receivedBy: 'Sunita Jadhav',
      mayStrike: true,
      struckReason: null,
    },
  ],
};

test('the owner sees what is due, strikes off a wrong entry and cancels a bill', async ({
  page,
}, info) => {
  test.slow();
  const state = await hub(page);
  let cancelled = false;
  await page.route('**/api/billing/{dues,cancel,strike}', async (route) => {
    if (!state.reachable) return route.abort();
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/billing/', '');
    if (path === 'dues') {
      return route.fulfill({
        json: {
          today,
          bills: cancelled ? [] : [owed],
          count: cancelled ? 0 : 1,
          totalDuePaise: cancelled ? 0 : 50_000,
        },
      });
    }
    const body = request.postDataJSON() as Record<string, unknown>;
    state.writes.push({ path, body, key: request.headers()['idempotency-key'] ?? '' });
    if (path === 'strike') return route.fulfill({ json: { result: {} } });
    cancelled = true;
    return route.fulfill({
      json: { result: { number: '4KHN/2627-00001', heldPaise: 10_000 } },
    });
  });
  await page.goto('/#/billing');
  await page.getByRole('tab', { name: 'Dues' }).click();
  await expect(page.getByText('Bills with dues: 1 · Total due: ₹500')).toBeVisible();
  await page.getByText('4KH/2627-00002').click();

  await page.getByRole('button', { name: 'Wrong entry: ₹100' }).click();
  const striking = page.getByRole('form', { name: 'Strike off ₹100' });
  await expect(striking.getByRole('button', { name: 'Strike off' })).toBeDisabled();
  await striking.getByLabel('Reason (required)').fill('Typed twice');
  await look(page, info, 'strike');
  await striking.getByRole('button', { name: 'Strike off' }).click();
  await expect(striking).toHaveCount(0);

  await page.getByRole('button', { name: 'Cancel bill' }).click();
  const form = page.getByRole('form', { name: 'Cancel bill 4KH/2627-00002' });
  await form.getByLabel('Reason (required)').fill('Wrong item');
  await look(page, info, 'cancel');
  state.reachable = false;
  await form.getByRole('button', { name: 'Issue credit note' }).click();
  await expect(form.getByRole('alert')).toContainText('did not answer');
  await expect(form.getByLabel('Reason (required)')).toHaveValue('Wrong item');
  state.reachable = true;
  await form.getByRole('button', { name: 'Issue credit note' }).click();
  await expect(
    page.getByText(
      'Bill 4KH/2627-00002 cancelled by credit note 4KHN/2627-00001. ₹100 is held for the patient.',
    ),
  ).toBeVisible();
  await expect(page.getByText('No money is due on any bill.')).toBeVisible();
  expect(state.writes.map(({ path, body }) => ({ path, body }))).toEqual([
    {
      path: 'strike',
      body: { paymentId: '019b76da-a800-7000-8000-0000000000f9', reason: 'Typed twice' },
    },
    { path: 'cancel', body: { billId: owed.id, reason: 'Wrong item' } },
  ]);
});

test('the desk gives back money held, and cannot cancel a bill', async ({ page }, info) => {
  test.slow();
  await signInAs(page, ['receptionist']);
  // Only billing is under test: the rest of the patient's page fails to load.
  await page.route(
    (url) => url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/auth/'),
    (route) => route.fulfill({ status: 500, json: {} }),
  );
  const state = await hub(page);
  await page.route('**/api/patients/profile', (route) =>
    route.fulfill({ json: { patient, family: [], duplicates: [], merged: [] } }),
  );
  let given = 0;
  const cancelledBill = {
    ...owed,
    creditNote: {
      number: '4KHN/2627-00001',
      date: today,
      issuedAt: new Date().toISOString(),
      reason: 'Wrong item',
      issuedBy: 'Dr. Meera Kulkarni',
    },
    standing: { ...owed.standing, duePaise: 0, overpaidPaise: 10_000 },
  };
  await page.route('**/api/billing/{patient,refund}', async (route) => {
    const request = route.request();
    if (request.url().endsWith('/patient')) {
      return route.fulfill({
        json: {
          today,
          bills: [cancelledBill],
          advanceHeldPaise: 10_000 - given,
          refundablePaise: 10_000 - given,
          advances: [],
          refunds:
            given === 0
              ? []
              : [
                  {
                    id: '019b76da-a800-7000-8000-000000000091',
                    patientId,
                    patientName: patient.fullName,
                    method: 'cash',
                    amountPaise: given,
                    reference: null,
                    reason: 'Not needed',
                    date: today,
                    refundedAt: new Date().toISOString(),
                    refundedBy: 'Sunita Jadhav',
                  },
                ],
        },
      });
    }
    const body = request.postDataJSON() as Record<string, unknown>;
    state.writes.push({ path: 'refund', body, key: '' });
    given = body['amountPaise'] as number;
    return route.fulfill({ json: { result: { refundId: 'x' } } });
  });

  await page.goto(`/#/patients/${patientId}`);
  const bills = page.getByRole('region', { name: 'Bills', exact: true });
  await expect(bills.getByText('Cancelled · ₹100 extra is held for the patient')).toBeVisible();
  await bills.getByText('4KH/2627-00002').click();
  await expect(bills.getByText('Cancelled by credit note 4KHN/2627-00001')).toBeVisible();
  await expect(bills.getByRole('button', { name: 'Cancel bill' })).toHaveCount(0);
  await expect(bills.getByRole('button', { name: /^Wrong entry/ })).toHaveCount(0);

  await bills.getByRole('button', { name: 'Give money back' }).click();
  const form = bills.getByRole('form', { name: 'Money back to Asha Pawar' });
  await expect(form.getByLabel('Amount given back (₹)')).toHaveValue('100');
  await form.getByLabel('Amount given back (₹)').fill('150');
  await expect(form.getByRole('alert')).toHaveText('Only ₹100 can be given back.');
  await form.getByLabel('Amount given back (₹)').fill('60');
  await form.getByLabel('Reason (required)').fill('Not needed');
  await look(page, info, 'refund');
  await form.getByRole('button', { name: 'Record ₹60 given back' }).click();
  await expect(bills.getByText('₹60 recorded as given back.')).toBeVisible();
  await expect(bills.getByText('Money held for the patient: ₹40')).toBeVisible();
  expect(state.writes.at(-1)?.body).toEqual({
    patientId,
    branchId,
    method: 'cash',
    amountPaise: 6_000,
    reason: 'Not needed',
  });
  await look(page, info, 'refunded');
});

const askedFor = {
  id: '019b76da-a800-7000-8000-0000000000a9',
  patientId,
  patientName: patient.fullName,
  items: ['1 × Dressing'],
  grossPaise: 15_000,
  discountPaise: 5_000,
  reason: 'Cannot pay it all today',
  askedBy: 'Sunita Jadhav',
  askedAt: new Date().toISOString(),
  state: 'waiting',
  decidedBy: null,
  billNumber: null,
};

test('the desk gives a small discount itself and asks the owner for a larger one', async ({
  page,
}, info) => {
  test.slow();
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  state.limit = 10;
  await page.goto('/#/billing');
  await page.getByRole('button', { name: 'New bill' }).click();
  await page.getByLabel('Patient’s name or phone number').fill('Asha');
  await page.getByRole('button', { name: 'Find' }).click();
  await page.getByRole('button', { name: /Asha Pawar/ }).click();

  const form = page.getByRole('form', { name: 'New bill for Asha Pawar' });
  await form.getByLabel('Add an item').selectOption({ label: 'Dressing · ₹150' });
  await expect(form.getByText('you may give up to 10% (₹15)')).toBeVisible();
  await form.getByLabel('Discount (₹)').fill('15');
  // A discount is never given without saying why.
  await expect(form.getByRole('button', { name: 'Issue bill' })).toBeDisabled();
  await form.getByLabel('Reason for the discount').fill('Cannot pay it all today');
  await expect(form.getByRole('status')).toHaveText('₹135');
  await expect(form.getByRole('button', { name: 'Issue bill' })).toBeEnabled();

  await form.getByLabel('Discount (₹)').fill('50');
  await expect(form.getByText('more than your limit')).toBeVisible();
  await look(page, info, 'discount-over-limit');
  state.reachable = false;
  await form.getByRole('button', { name: 'Ask the owner' }).click();
  await expect(form.getByRole('alert')).toContainText('nothing was sent');
  state.reachable = true;
  await form.getByRole('button', { name: 'Ask the owner' }).click();
  await expect(page.getByText('Sent to the owner.', { exact: false })).toBeVisible();
  expect(state.writes.at(-1)).toMatchObject({
    path: 'billing/discounts/ask',
    body: { discount: { paise: 5_000, reason: 'Cannot pay it all today' } },
  });

  // The owner's answer arrives while the screen stays open.
  state.discounts = [{ ...askedFor, state: 'approved', decidedBy: 'Dr. Meera Kulkarni' }];
  const list = page.getByRole('region', { name: 'Discounts today' });
  await expect(list.getByText('Approved, not yet billed')).toBeVisible({ timeout: 20_000 });
  await expect(list.getByRole('button', { name: /^Approve/ })).toHaveCount(0);
  await list.getByRole('button', { name: 'Issue the bill for Asha Pawar' }).click();
  await expect.poll(() => state.writes.at(-1)?.path).toBe('billing/discounts/issue');
  expect(state.writes.at(-1)?.body).toEqual({ requestId: askedFor.id });
});

test('the owner is told of a discount and approves it on a phone', async ({ page }, info) => {
  const state = await hub(page);
  state.discounts = [askedFor];
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/#/today');
  await page.getByRole('link', { name: 'Discounts waiting for your approval: 1' }).click();
  const list = page.getByRole('region', { name: 'Discounts today' });
  await expect(list.getByText('₹50 off ₹150 · ₹100 to pay')).toBeVisible();
  await look(page, info, 'discount-approval');
  await list.getByRole('button', { name: 'Approve the discount for Asha Pawar' }).click();
  await expect(list.getByRole('status')).toHaveText('Approved for Asha Pawar.');
  expect(state.writes.at(-1)).toMatchObject({
    path: 'billing/discounts/decide',
    body: { requestId: askedFor.id, approve: true },
  });

  state.limit = 10;
  await page.getByRole('tab', { name: 'Price list' }).click();
  const limit = page.getByLabel('Reception: largest discount without approval (%)');
  await expect(limit).toHaveValue('10');
  await limit.fill('120');
  await page.getByRole('button', { name: 'Save discount limit' }).click();
  await expect(page.getByText('Enter a whole number from 0 to 100.')).toBeVisible();
  await limit.fill('15');
  await page.getByRole('button', { name: 'Save discount limit' }).click();
  await expect.poll(() => state.writes.at(-1)?.path).toBe('billing/discount-limit');
  expect(state.writes.at(-1)?.body).toEqual({ role: 'receptionist', maxPercent: 15 });
});

test('the desk opens the drawer, counts it and says why it is short', async ({ page }, info) => {
  test.slow();
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  await page.goto('/#/billing');
  await page.getByRole('tab', { name: 'Cash' }).click();
  const drawer = page.getByRole('region', { name: 'Cash drawer' });
  await expect(drawer.getByText('Needs the opening cash')).toBeVisible();

  const opening = drawer.getByRole('form', { name: 'Opening cash' });
  await expect(opening.getByText('The last count left ₹2,000.')).toBeVisible();
  await opening.getByLabel('Opening cash (₹)').fill('1000');
  // Less than was left: it needs a reason before it can be recorded.
  await expect(opening.getByRole('button', { name: 'Record opening cash' })).toBeDisabled();
  await opening.getByLabel('Why it differs').fill('Rest taken to the bank');
  await opening.getByRole('button', { name: 'Record opening cash' }).click();
  await expect(drawer.getByRole('status')).toHaveText('Opening cash recorded.');

  await drawer.getByRole('button', { name: 'Pay from the drawer' }).click();
  const petty = drawer.getByRole('form', { name: 'Pay from the drawer' });
  await petty.getByLabel('What it was for').fill('Drinking water');
  await petty.getByLabel('Amount (₹)').fill('180');
  await look(page, info, 'cash-petty');
  await petty.getByRole('button', { name: 'Record cash paid' }).click();
  await expect(drawer.getByRole('status')).toHaveText('Expense recorded.');
  expect(state.writes.at(-1)?.body).toEqual({
    branchId,
    category: 'supplies',
    description: 'Drinking water',
    amountPaise: 18_000,
    gstPaise: 0,
    payment: { method: 'cash', amountPaise: 18_000 },
  });

  const count = drawer.getByRole('form', { name: 'Count the drawer' });
  await count.getByLabel('Cash counted (₹)').fill('1480');
  await expect(count.getByText('Short by ₹20')).toBeVisible();
  await count.getByLabel('Why it differs').fill('Tea for the staff');
  await look(page, info, 'cash-count');

  state.reachable = false;
  await count.getByRole('button', { name: 'Record count' }).click();
  await expect(count.getByRole('alert')).toContainText('nothing was recorded');
  await expect(count.getByLabel('Cash counted (₹)')).toHaveValue('1480');
  state.reachable = true;
  await count.getByRole('button', { name: 'Record count' }).click();
  await expect(drawer.getByRole('status')).toHaveText('Count recorded.');
  await expect(drawer.getByText('Counted ₹1,480, expected ₹1,500 · Short by ₹20')).toBeVisible();
  expect(state.writes.at(-1)?.body).toEqual({
    branchId,
    countedPaise: 148_000,
    expectedPaise: 150_000,
    reason: 'Tea for the staff',
  });
  await look(page, info, 'cash-counted');
});

const vendorId = '019b76da-a800-7000-8000-0000000000a1';

/** A supplier's bill of ₹1,000 with nothing paid yet, then whatever is paid of it. */
function expenseBook(paid: number) {
  const expense = {
    id: '019b76da-a800-7000-8000-0000000000a2',
    branchId,
    vendorId,
    vendorName: 'Sahyadri Medical',
    vendorGstin: null,
    category: 'medicines',
    description: 'Dressing material',
    billNumber: 'SMD/1',
    billDate: today,
    amountPaise: 100_000,
    gstPaise: 5_000,
    paidPaise: paid,
    duePaise: 100_000 - paid,
    recordedBy: 'Anjali Deshpande',
    recordedAt: new Date().toISOString(),
    struck: null,
    payments: paid
      ? [
          {
            id: '019b76da-a800-7000-8000-0000000000a3',
            method: 'bank',
            amountPaise: paid,
            reference: 'NEFT 1',
            date: today,
            paidBy: 'Anjali Deshpande',
            struck: null,
          },
        ]
      : [],
  };
  return {
    today,
    month: today.slice(0, 7),
    expenses: [expense],
    owed: expense.duePaise > 0 ? [expense] : [],
    vendors: [
      {
        id: vendorId,
        name: 'Sahyadri Medical',
        phone: '+915550001234',
        gstin: null,
        active: true,
        duePaise: expense.duePaise,
      },
    ],
    branches: [{ id: branchId, name: 'Kothrud' }],
    totalPaise: expense.amountPaise,
    totalDuePaise: expense.duePaise,
  };
}

test('the owner records an expense and pays a vendor', async ({ page }, info) => {
  test.slow();
  await signInAs(page, ['owner']);
  await hub(page);
  let paid = 0;
  let reachable = true;
  const writes: unknown[] = [];
  await page.route('**/api/billing/expenses**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/expenses')) return route.fulfill({ json: expenseBook(paid) });
    if (!reachable) return route.abort();
    const body = route.request().postDataJSON() as { amountPaise: number };
    writes.push(body);
    if (path.endsWith('/pay')) paid += body.amountPaise;
    return route.fulfill({ json: { result: {} } });
  });
  await page.goto('/#/billing');
  await page.getByRole('tab', { name: 'Expenses' }).click();

  await page.getByRole('button', { name: 'Record an expense' }).click();
  const form = page.getByRole('form', { name: 'Record an expense' });
  await form.getByLabel('What it was for').fill('Printer paper');
  await form.getByLabel('Amount (₹)', { exact: true }).fill('250');
  await form.getByLabel('Paid by').selectOption('');
  // Nothing can be owed to nobody.
  await expect(form.getByRole('button', { name: 'Record expense' })).toBeDisabled();
  await form.getByLabel('Vendor', { exact: true }).selectOption(vendorId);
  await look(page, info, 'expense-new');
  await form.getByRole('button', { name: 'Record expense' }).click();
  await expect(page.getByText('Expense recorded.')).toBeVisible();
  expect(writes.at(-1)).toEqual({
    branchId,
    vendorId,
    category: 'supplies',
    description: 'Printer paper',
    billDate: today,
    amountPaise: 25_000,
    gstPaise: 0,
  });

  const owed = page.getByRole('region', { name: 'Owed to vendors' });
  await owed.getByRole('button', { name: 'Pay', exact: true }).click();
  const pay = owed.getByRole('form', { name: 'Pay for Dressing material' });
  await pay.getByLabel('Amount (₹)').fill('400');
  await pay.getByLabel('Paid by').selectOption('bank');
  await pay.getByLabel('Transaction or cheque number').fill('NEFT 1');
  reachable = false;
  await pay.getByRole('button', { name: 'Record payment' }).click();
  await expect(pay.getByRole('alert')).toContainText('nothing was recorded');
  reachable = true;
  await pay.getByRole('button', { name: 'Record payment' }).click();
  await expect(owed.getByText('To pay: ₹600')).toBeVisible();
  await look(page, info, 'expenses');
});

const gstReport = {
  today,
  from: '2026-12-01',
  to: '2026-12-31',
  registrations: [{ gstin: '27AAAAA0000A1Z2', branches: ['Kothrud'] }],
  gstin: '27AAAAA0000A1Z2',
  partial: false,
  rates: [{ gstRate: 5, taxablePaise: 100_000, cgstPaise: 2_500, sgstPaise: 2_500 }],
  exemptPaise: 45_000,
  nilPaise: 0,
  codes: [
    {
      taxCode: '999722',
      gstRate: 5,
      quantity: 1,
      totalPaise: 105_000,
      taxablePaise: 100_000,
      cgstPaise: 2_500,
      sgstPaise: 2_500,
    },
  ],
  documents: [
    {
      kind: 'bill',
      series: '4KH',
      from: '4KH/2627-00001',
      to: '4KH/2627-00009',
      count: 9,
    },
  ],
  inputTax: [
    {
      billDate: '2026-12-08',
      vendorName: 'Sai Medical Distributors',
      vendorGstin: '29BBBBB0000B1ZB',
      billNumber: 'SMD/2140',
      amountPaise: 472_000,
      gstPaise: 22_476,
      interState: true,
    },
  ],
  taxWithoutGstinPaise: 1_800,
  unregisteredPaise: 0,
};

test('the owner reads the GST figures and takes the files', async ({ page }, info) => {
  test.slow();
  await signInAs(page, ['owner']);
  await hub(page);
  let reachable = true;
  const asked: unknown[] = [];
  await page.route('**/api/billing/gst', async (route) => {
    if (!reachable) return route.abort();
    return route.fulfill({ json: gstReport });
  });
  await page.route('**/api/billing/books/file', async (route) => {
    if (!reachable) return route.abort();
    asked.push(route.request().postDataJSON());
    return route.fulfill({
      json: { filename: 'vouchers.xml', mediaType: 'application/xml', content: '<ENVELOPE/>' },
    });
  });
  await page.goto('/#/billing');
  await page.getByRole('tab', { name: 'GST and Tally' }).click();
  await expect(page.getByRole('heading', { name: 'GSTIN 27AAAAA0000A1Z2' })).toBeVisible();
  await expect(page.getByText('Sai Medical Distributors')).toBeVisible();
  await look(page, info, 'gst');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tally vouchers (XML)' }).click();
  expect((await download).suggestedFilename()).toBe('vouchers.xml');
  expect(asked).toEqual([
    { from: expect.any(String), to: expect.any(String), file: 'tally-vouchers' },
  ]);

  reachable = false;
  await page.getByRole('button', { name: 'Tally ledgers (XML)' }).click();
  await expect(page.getByRole('alert')).toContainText('could not be made');
  await page.getByRole('textbox', { name: 'From' }).fill('2026-11-01');
  await expect(page.getByText('GST figures and files need')).toBeVisible();
});

test('a bill and its credit note print on A4 and receipt paper, even with the hub lost', async ({
  page,
}, info) => {
  test.slow();
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  const line = {
    description: 'Cosmetic skin peel',
    taxCode: '999722',
    quantity: 1,
    unitPricePaise: 105_000,
    gstRate: 5,
    amountPaise: 105_000,
    taxablePaise: 100_000,
    cgstPaise: 2_500,
    sgstPaise: 2_500,
  };
  const bill = {
    ...owed,
    document: 'tax-invoice',
    lines: [line],
    sheet: { ...owed.sheet, gstin: '27AAPFU0939F1ZV' },
    totalPaise: 105_000,
    standing: { ...owed.standing, paidPaise: 10_000, duePaise: 0, overpaidPaise: 10_000 },
    creditNote: {
      number: '4KHN/2627-00001',
      date: today,
      issuedAt: new Date().toISOString(),
      reason: 'Wrong item',
      issuedBy: 'Dr. Meera Kulkarni',
    },
  };
  await page.route('**/api/billing/dues', (route) =>
    route.fulfill({ json: { today, bills: [bill], count: 1, totalDuePaise: 0 } }),
  );
  await page.goto('/#/billing');
  await page.getByRole('tab', { name: 'Dues' }).click();
  await page.getByText('4KH/2627-00002').click();
  await expect(page.getByRole('button', { name: 'Print on A4' })).toBeVisible();
  await look(page, info, 'print-buttons');
  await page.evaluate(() => {
    window.print = () => undefined;
  });
  // The paper is drawn from what the screen holds.
  state.reachable = false;
  const sheet = page.locator('body > .ck-slip');
  const paper = async (button: string, name: string, words: string[]) => {
    await page.emulateMedia({ media: 'screen' });
    await page.getByRole('button', { name: button, exact: true }).click();
    await page.emulateMedia({ media: 'print' });
    await expect(sheet).toBeVisible();
    for (const text of words) await expect(sheet).toContainText(text);
    await page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
    // The browser says when the print dialog has closed.
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await expect(sheet).toHaveCount(0);
  };
  const common = [
    'Family medicine for all ages',
    '27AAPFU0939F1ZV',
    'Cosmetic skin peel',
    '999722',
    '₹1,050',
    'Place of supply',
  ];
  const cancelled = 'CANCELLED by credit note 4KHN/2627-00001';
  await paper('Print on A4', 'bill-a4', [
    ...common,
    'Tax invoice',
    'Rupees one thousand fifty only',
    'authorised signatory',
    cancelled,
  ]);
  await paper('Print receipt', 'bill-receipt', [...common, 'GST 5% on ₹1,000', cancelled]);
  await paper('Print credit note on A4', 'credit-note-a4', [
    ...common,
    'Credit note',
    'Against bill 4KH/2627-00002',
  ]);
  await paper('Print credit note receipt', 'credit-note-receipt', [
    ...common,
    'Against bill 4KH/2627-00002',
  ]);
});
