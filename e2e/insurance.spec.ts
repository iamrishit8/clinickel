/**
 * Insurance paperwork, with the hub's answers given here: adding a policy, preparing a claim,
 * recording where it stands, a doctor attaching papers, the printed pages, and the hub away.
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

const patientId = '019b76da-a800-7000-8000-0000000000a1';
const patient = {
  id: patientId,
  fullName: 'Asha Pawar',
  phone: '+915550001234',
  sex: 'female',
  dateOfBirth: '1990-04-02',
  dateOfBirthEstimated: false,
  preferredLanguage: 'en',
};
const policy = {
  id: '019b76da-a800-7000-8000-0000000000e1',
  patientId,
  insurer: 'Sahyadri General Insurance',
  tpa: null,
  policyNumber: 'SGI/417',
  memberId: null,
  holderName: 'Asha Pawar',
  relation: 'self',
  employer: null,
  validFrom: null,
  validTo: null,
  active: true,
};
const bill = {
  id: '019b76da-a800-7000-8000-0000000000f1',
  number: 'KTH/26-27/H0001',
  date: '2027-01-02',
  totalPaise: 65_000,
  cancelled: false,
  cover: 'not_checked',
};

/** Answers the reads, and keeps what is written. */
async function hub(page: Page) {
  const state = {
    reachable: true,
    policies: [] as object[],
    claim: undefined as Record<string, unknown> | undefined,
    writes: [] as { path: string; body: Record<string, unknown> }[],
  };
  const history = (status: string) => ({
    status,
    date: '2027-01-02',
    amountPaise: null,
    reference: null,
    note: null,
    by: 'Sunita Jadhav',
    at: `2027-01-02T0${String(state.writes.length)}:00:00.000Z`,
  });
  await page.route('**/api/patients/profile', (route) =>
    route.fulfill({ json: { patient, family: [], duplicates: [], merged: [] } }),
  );
  await page.route('**/api/insurance/**', async (route) => {
    if (!state.reachable) return route.abort();
    const path = new URL(route.request().url()).pathname.replace('/api/insurance/', '');
    const claims = state.claim ? [state.claim] : [];
    if (path === 'patient') {
      return route.fulfill({
        json: {
          today: '2027-01-02',
          policies: state.policies,
          claims,
          claimable: state.claim ? [] : [bill],
        },
      });
    }
    if (path === 'open') return route.fulfill({ json: { today: '2027-01-02', claims } });
    if (path === 'choices') {
      return route.fulfill({
        json: {
          diagnosis: null,
          prescriptions: [
            {
              id: '019b76da-a800-7000-8000-000000000101',
              date: '2027-01-02',
              doctor: 'Dr. Arjun Deshpande',
              medicines: ['Paracetamol'],
              chosen: false,
            },
          ],
          certificates: [],
        },
      });
    }
    if (path === 'pack') {
      return route.fulfill({
        json: {
          claim: state.claim,
          clinicName: 'Aarogya Clinic',
          patient: { ...patient, name: patient.fullName },
          bills: [
            {
              ...bill,
              document: 'bill',
              sheet: {
                clinicName: 'Aarogya Clinic',
                branch: {
                  name: 'Kothrud',
                  address: '12 Paud Road',
                  city: 'Pune',
                  state: 'Maharashtra',
                  pinCode: '411038',
                  phone: '02055500100',
                },
                gstin: null,
                patientName: 'Asha Pawar',
              },
              lines: [
                {
                  description: 'Dressing',
                  taxCode: null,
                  quantity: 1,
                  unitPricePaise: 65_000,
                  gstRate: null,
                  amountPaise: 65_000,
                  taxablePaise: 65_000,
                  cgstPaise: 0,
                  sgstPaise: 0,
                },
              ],
              discountPaise: 0,
              paidPaise: 65_000,
            },
          ],
          doctor: { name: 'Dr. Arjun Deshpande', registrationNumber: 'MMC-0001' },
          diagnosis: 'Invented sprain',
          prescriptions: [],
          certificates: [],
          leftOut: 0,
        },
      });
    }
    const body = route.request().postDataJSON() as Record<string, unknown>;
    state.writes.push({ path, body });
    if (path === 'policies/save') state.policies = [policy];
    if (path === 'prepare') {
      state.claim = {
        id: '019b76da-a800-7000-8000-000000000102',
        patientId,
        patientName: 'Asha Pawar',
        preparedAt: '2027-01-02T05:00:00.000Z',
        preparedBy: 'Sunita Jadhav',
        policy,
        bills: [bill],
        claimedPaise: 65_000,
        status: 'prepared',
        history: [history('prepared')],
        release: null,
      };
    }
    if (path === 'status' && state.claim) {
      state.claim = {
        ...state.claim,
        status: body['status'],
        history: [history('prepared'), history(String(body['status']))],
      };
    }
    if (path === 'release' && state.claim) {
      state.claim = {
        ...state.claim,
        release: {
          by: 'Dr. Arjun Deshpande',
          at: '2027-01-02T06:00:00.000Z',
          diagnosis: body['diagnosis'],
          prescriptions: 1,
          certificates: 0,
        },
      };
    }
    return route.fulfill({ json: { result: {} } });
  });
  return state;
}

async function openPatient(page: Page) {
  await page.goto(`/#/patients/${patientId}`);
  return page.getByRole('region', { name: 'Insurance' });
}

test('the desk records a policy, prepares a claim, prints it and follows it', async ({
  page,
}, info) => {
  const state = await hub(page);
  // Printing is left to the browser; here the pages are looked at instead.
  await page.addInitScript(() => {
    window.print = () => undefined;
  });
  await signInAs(page, ['receptionist']);
  const section = await openPatient(page);

  await section.getByRole('button', { name: 'Add a policy' }).click();
  const form = section.getByRole('form', { name: 'Add a policy' });
  await expect(form.getByRole('button', { name: 'Save policy' })).toBeDisabled();
  await form.getByLabel('Insurer', { exact: true }).fill(policy.insurer);
  await form.getByLabel('Policy number').fill(policy.policyNumber);
  await look(page, info, 'insurance-policy');
  await form.getByRole('button', { name: 'Save policy' }).click();
  await expect(section.getByRole('status')).toHaveText('Policy saved.');

  await section.getByRole('button', { name: 'Prepare a claim' }).click();
  const claim = section.getByRole('form', { name: 'Prepare a claim' });
  await expect(claim.getByText('Policy dates not checked')).toBeVisible();
  await claim.getByRole('checkbox').check();
  await expect(claim.getByRole('status')).toContainText('650');
  await look(page, info, 'insurance-claim');
  await claim.getByRole('button', { name: 'Prepare claim' }).click();
  await expect(section.getByText('Claim prepared.')).toBeVisible();
  // The desk attaches no clinical papers.
  await expect(section.getByRole('button', { name: 'Attach clinical papers' })).toHaveCount(0);

  await section.getByRole('button', { name: 'Update status' }).click();
  const status = section.getByRole('form', { name: 'Update status' });
  await status.getByLabel('New status').selectOption('submitted');
  await status.getByRole('button', { name: 'Save status' }).click();
  await expect(section.getByText('Status saved.')).toBeVisible();
  expect(state.writes.at(-1)?.body).toMatchObject({ seen: 'prepared', status: 'submitted' });
  await look(page, info, 'insurance-submitted');

  await section.getByRole('button', { name: 'Print claim papers' }).click();
  const sheet = page.locator('body > .ck-slip');
  await expect(sheet).toContainText('Outpatient reimbursement claim');
  await page.emulateMedia({ media: 'print' });
  await expect(sheet).toContainText('Invented sprain');
  await expect(sheet).toContainText('Asha Pawar');
  await expect(sheet).toContainText('KTH/26-27/H0001');
  await page.screenshot({ path: info.outputPath('insurance-papers.png'), fullPage: true });
});

test('a doctor attaches papers, and the claim shows on Billing', async ({ page }, info) => {
  const state = await hub(page);
  state.policies = [policy];
  await signInAs(page, ['owner', 'doctor']);
  const section = await openPatient(page);
  await section.getByRole('button', { name: 'Prepare a claim' }).click();
  await section.getByRole('checkbox').check();
  await section.getByRole('button', { name: 'Prepare claim' }).click();

  await section.getByRole('button', { name: 'Attach clinical papers' }).click();
  const form = section.getByRole('form', { name: 'Attach clinical papers' });
  await form.getByLabel('Diagnosis for the claim form').fill('Invented sprain');
  await form.getByRole('checkbox').check();
  await look(page, info, 'insurance-release');
  await form.getByRole('button', { name: 'Save attachments' }).click();
  await expect(section.getByText('Diagnosis: Invented sprain')).toBeVisible();

  await page.goto('/#/billing');
  await page.getByRole('tab', { name: 'Insurance' }).click();
  await expect(page.getByRole('heading', { name: /Asha Pawar/ })).toBeVisible();
  await look(page, info, 'insurance-open');

  state.reachable = false;
  await page.getByRole('button', { name: 'Update status' }).click();
  const status = page.getByRole('form', { name: 'Update status' });
  await status.getByLabel('New status').selectOption('submitted');
  await status.getByRole('button', { name: 'Save status' }).click();
  await expect(status.getByRole('alert')).toContainText('Not saved');
});
