/**
 * The setup wizard and the staff screen, with the hub's answers given here: what is shown, what is
 * checked before sending, and what happens with the hub out of reach. Saving to the real hub is
 * part of the owner's sign-in in `auth.spec.ts`.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';
import { expect, test } from './fixtures.ts';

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
const doctorId = '019b76da-a800-7000-8000-0000000000d1';
const clinic = {
  name: 'Sahyadri Family Clinic',
  branches: [
    {
      id: branchId,
      name: 'Kothrud',
      address: '12 Example Lane, Kothrud',
      city: 'Pune',
      state: 'Maharashtra',
      pinCode: '411038',
      phone: '+915550000000',
      active: true,
    },
  ],
};
const staff = [
  {
    id: doctorId,
    fullName: 'Dr. Arjun Deshpande',
    phone: '+915550000101',
    roles: ['owner', 'doctor'],
    registrationNumber: 'DEMO-MMC-0002',
    branches: 'all',
    active: true,
  },
];
const setup = {
  hours: [],
  doctors: [
    {
      staffId: doctorId,
      fullName: 'Dr. Arjun Deshpande',
      registrationNumber: 'DEMO-MMC-0002',
      active: true,
      profile: null,
    },
  ],
  schedules: [],
  letterhead: null,
};

/** Answers the reads, and keeps what is written. */
async function hub(page: Page) {
  const state = { reachable: true, writes: [] as { path: string; body: unknown; key: string }[] };
  await page.route('**/api/identity/**', async (route) => {
    const request = route.request();
    if (!state.reachable) return route.abort();
    const path = new URL(request.url()).pathname.replace('/api/identity/', '');
    if (request.method() === 'GET') {
      return route.fulfill({ json: { clinic, staff, setup }[path] ?? null });
    }
    state.writes.push({
      path,
      body: request.postDataJSON() as unknown,
      key: request.headers()['idempotency-key'] ?? '',
    });
    return route.fulfill({ json: { result: null } });
  });
  return state;
}

test('walks through hours, doctors, fees and letterhead', async ({ page }, info) => {
  // Many screens, each scanned four ways.
  test.slow();
  const state = await hub(page);
  await page.goto('/#/settings');
  await expect(
    page.getByText('Still to do: Hours, Fees, Schedule, Letterhead.', { exact: true }),
  ).toBeVisible();
  await look(page, info, 'clinic');

  // A branch's details are checked before anything is sent.
  await page.getByRole('button', { name: 'Add branch' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add branch' });
  await dialog.getByLabel(/^PIN code/).fill('12');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('Enter a 6-digit PIN code.')).toBeVisible();
  await look(page, info, 'branch');
  await page.keyboard.press('Escape');
  expect(state.writes).toEqual([]);

  await page.getByRole('button', { name: 'Next: Hours' }).click();
  const monday = page.getByRole('group', { name: 'Monday' });
  await monday.getByRole('button', { name: 'Add hours' }).click();
  await monday.getByLabel('Closes').fill('08:00');
  await page.getByRole('button', { name: 'Save hours for Kothrud' }).click();
  await expect(monday.getByText('Closing time must be after opening time.')).toBeVisible();
  await monday.getByLabel('Closes').fill('13:00');
  await monday.getByRole('button', { name: 'Use Monday’s hours up to Saturday' }).click();
  await expect(page.getByRole('group', { name: 'Sunday' }).getByText('Closed')).toBeVisible();
  await look(page, info, 'hours');
  await page.getByRole('button', { name: 'Save hours for Kothrud' }).click();
  await expect.poll(() => state.writes.length).toBe(1);
  expect(state.writes[0]).toMatchObject({ path: 'set-opening-hours', body: { branchId } });
  expect((state.writes[0]?.body as { periods: unknown[] }).periods).toHaveLength(6);

  await page.getByRole('button', { name: 'Next: Doctors' }).click();
  await page.getByRole('button', { name: 'Add doctor' }).click();
  const add = page.getByRole('dialog', { name: 'Add doctor' });
  await add.getByLabel(/^Full name/).fill('Dr. Farida Shaikh');
  await add.getByLabel(/^Mobile number/).fill('55500 00101');
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add.getByText('Someone in this clinic already uses that number.')).toBeVisible();
  await expect(add.getByText('A doctor needs a registration number.')).toBeVisible();
  await look(page, info, 'add-doctor');
  await page.keyboard.press('Escape');
  await look(page, info, 'doctors');

  await page.getByRole('button', { name: 'Next: Fees' }).click();
  const fees = page.getByRole('form', { name: 'Dr. Arjun Deshpande' });
  // Nobody has chosen a fee, so none is filled in.
  await expect(fees.getByLabel(/^Consultation fee/)).toHaveValue('');
  await fees.getByRole('button', { name: 'Save fees' }).click();
  await expect(fees.getByText('Enter an amount from 0 to 100000.')).toHaveCount(2);
  await fees.getByLabel(/^Consultation fee/).fill('500');
  await fees.getByLabel(/^Follow-up fee/).fill('300.50');
  await fees.getByLabel(/^Follow-up within/).fill('7');
  await look(page, info, 'fees');

  // With the hub out of reach nothing is saved, nothing typed is lost, and sending again
  // cannot make the change twice.
  const keys: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('set-doctor-profile')) {
      keys.push(request.headers()['idempotency-key'] ?? '');
    }
  });
  state.reachable = false;
  await fees.getByRole('button', { name: 'Save fees' }).click();
  await expect(fees.getByText('Nothing has been saved.')).toBeVisible();
  await expect(fees.getByLabel(/^Consultation fee/)).toHaveValue('500');
  state.reachable = true;
  await fees.getByRole('button', { name: 'Save fees' }).click();
  await expect.poll(() => state.writes.length).toBe(2);
  expect(state.writes[1]?.body).toMatchObject({
    consultationFeePaise: 50_000,
    followUpFeePaise: 30_050,
    followUpDays: 7,
  });
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);

  // The week itself is covered in `schedule.spec.ts`.
  await page.getByRole('button', { name: 'Next: Schedule' }).click();
  await expect(page.getByRole('button', { name: 'Save schedule' })).toBeVisible();

  await page.getByRole('button', { name: 'Next: Letterhead' }).click();
  await page.getByLabel('Line under the clinic name').fill('Family medicine for all ages');
  await page.getByLabel('Logo').setInputFiles({
    name: 'logo.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
  });
  await expect(page.getByText('Choose a PNG or JPEG picture')).toBeVisible();
  const preview = page.getByRole('region', { name: 'How the page will look' });
  await expect(preview.getByText('Family medicine for all ages')).toBeVisible();
  await expect(preview.getByText('DEMO-MMC-0002')).toBeVisible();
  await look(page, info, 'letterhead');
});

test('the staff screen keeps the last owner, and says when it cannot load', async ({
  page,
}, info) => {
  const state = await hub(page);
  state.reachable = false;
  await page.goto('/#/staff');
  await expect(page.getByRole('alert')).toContainText('could not be loaded');
  state.reachable = true;
  await page.getByRole('button', { name: 'Try again' }).click();

  await page.getByRole('button', { name: 'Change: Dr. Arjun Deshpande' }).click();
  const dialog = page.getByRole('dialog', { name: 'Change details' });
  await dialog.getByLabel('Owner').uncheck();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('The clinic needs at least one owner.')).toBeVisible();
  expect(state.writes).toEqual([]);
  await look(page, info, 'staff');
});

test.describe('on a device set to Hindi', () => {
  test.use({ locale: 'hi-IN' });

  test('the steps are in Hindi and fit a phone', async ({ page }, info) => {
    await hub(page);
    await page.goto('/#/settings');
    for (const step of ['क्लिनिक', 'समय', 'डॉक्टर', 'फ़ीस', 'कार्यक्रम', 'लेटरहेड']) {
      await page.getByRole('tab', { name: step }).click();
      await expect(page.getByRole('tab', { name: step })).toHaveAttribute('aria-selected', 'true');
    }
    await look(page, info, 'hindi');
  });
});
