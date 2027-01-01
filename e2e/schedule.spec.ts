/**
 * Doctors' schedules, the day's slots and holidays, with the hub's answers given here: what is
 * shown, what is checked before sending, and what happens with the hub out of reach.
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
const doctorId = '019b76da-a800-7000-8000-0000000000d1';
const clinic = {
  name: 'Sahyadri Family Clinic',
  branches: [{ id: branchId, name: 'Kothrud', active: true }],
};
const staff = [
  {
    id: doctorId,
    fullName: 'Dr. Arjun Deshpande',
    roles: ['doctor'],
    branches: 'all',
    active: true,
  },
];
// Every day, so that the test does not depend on the weekday it runs on.
const sessions = [1, 2, 3, 4, 5, 6, 7].map((day) => ({
  day,
  starts: '10:00',
  ends: '11:00',
  slotMinutes: 15,
  walkInQuota: 1,
  onlineQuota: 2,
}));
const doctors = [{ staffId: doctorId, fullName: 'Dr. Arjun Deshpande', active: true }];

/** Answers the reads, and keeps what is written. */
async function hub(page: Page, schedules: unknown[] = [{ staffId: doctorId, branchId, sessions }]) {
  const state = {
    reachable: true,
    holidays: [] as object[],
    writes: [] as { path: string; body: Record<string, unknown>; key: string }[],
  };
  await page.route('**/api/{identity,schedule,appointments}/**', async (route) => {
    const request = route.request();
    if (!state.reachable) return route.abort();
    const path = new URL(request.url()).pathname.replace('/api/', '');
    if (path === 'appointments/day') return route.fulfill({ json: [] });
    if (request.method() === 'GET') {
      const answers: Record<string, unknown> = {
        'identity/clinic': clinic,
        'identity/staff': staff,
        'identity/setup': {
          hours: [{ branchId, day: 1, opens: '09:00', closes: '13:00' }],
          doctors: doctors.map((one) => ({ ...one, registrationNumber: 'D-1', profile: null })),
          schedules,
          letterhead: null,
        },
        'schedule/holidays': state.holidays,
      };
      // Nothing booked.
      if (path.startsWith('appointments/')) return route.fulfill({ json: [] });
      return route.fulfill({ json: answers[path] ?? null });
    }
    const body = request.postDataJSON() as Record<string, unknown>;
    state.writes.push({ path, body, key: request.headers()['idempotency-key'] ?? '' });
    if (path === 'schedule/add-holiday') state.holidays = [{ id: 'h1', ...body }];
    if (path === 'schedule/cancel-holiday') state.holidays = [];
    return route.fulfill({ json: { result: null } });
  });
  return state;
}

test('the owner sets a doctor’s week', async ({ page }, info) => {
  test.slow();
  const state = await hub(page, []);
  await page.goto('/#/settings');
  await page.getByRole('tab', { name: 'Schedule' }).click();
  const monday = page.getByRole('group', { name: 'Monday' });
  await monday.getByRole('button', { name: 'Add session' }).click();
  await expect(monday.getByText('18 places')).toBeVisible();

  // More places held and offered than there are is caught before anything is sent.
  await monday.getByLabel('Held for walk-ins').fill('15');
  await monday.getByLabel('Most online').fill('5');
  await page.getByRole('button', { name: 'Save schedule' }).click();
  await expect(monday.getByRole('alert')).toContainText('more than this session has');
  expect(state.writes).toEqual([]);
  await look(page, info, 'schedule');

  await monday.getByLabel('Held for walk-ins').fill('4');
  state.reachable = false;
  await page.getByRole('button', { name: 'Save schedule' }).click();
  await expect(page.getByText('Nothing has been saved.')).toBeVisible();
  await expect(monday.getByLabel('Held for walk-ins')).toHaveValue('4');

  state.reachable = true;
  await page.getByRole('button', { name: 'Save schedule' }).click();
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible();
  expect(state.writes).toMatchObject([
    {
      path: 'schedule/set-doctor-schedule',
      body: {
        staffId: doctorId,
        branchId,
        sessions: [
          {
            day: 1,
            starts: '10:00',
            ends: '13:00',
            slotMinutes: 10,
            walkInQuota: 4,
            onlineQuota: 5,
          },
        ],
      },
    },
  ]);
});

test('the desk sees the day’s slots, and a holiday closes them', async ({ page }, info) => {
  test.slow();
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  await page.goto('/#/appointments');
  const doctor = page.getByRole('region', { name: 'Dr. Arjun Deshpande' });
  const later = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
    new Date(Date.now() + 2 * 86_400_000),
  );
  await page.getByLabel('Date').fill(later);
  await expect(doctor.getByText('4 places · 1 held for walk-ins · up to 2 online')).toBeVisible();
  await expect(doctor.getByRole('listitem')).toHaveText(['10:00', '10:15', '10:30', '10:45']);
  await look(page, info, 'slots');

  await page.getByRole('tab', { name: 'Holidays' }).click();
  await page.getByRole('button', { name: 'Add holiday' }).click();
  await expect(page.getByText('Choose a date.')).toBeVisible();
  expect(state.writes).toEqual([]);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  await page.getByLabel(/^First day/).fill(today);
  await page.getByLabel(/^Last day/).fill(later);
  await page.getByLabel(/^Reason/).fill('Festival');
  await page.getByRole('button', { name: 'Add holiday' }).click();
  await expect(page.getByRole('list', { name: 'Holidays' })).toContainText('Festival');
  expect(state.writes[0]?.body).toEqual({
    staffId: null,
    branchId: null,
    from: today,
    to: later,
    reason: 'Festival',
  });
  await look(page, info, 'holidays');

  await page.getByRole('tab', { name: 'Day', exact: true }).click();
  await expect(doctor.getByText('No appointments: Festival')).toBeVisible();
  await expect(doctor.getByRole('listitem')).toHaveCount(0);

  await page.getByRole('tab', { name: 'Holidays' }).click();
  await page.getByRole('button', { name: 'Cancel holiday' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel holiday' }).click();
  await expect(page.getByText('No holidays are coming up.')).toBeVisible();
  expect(state.writes[1]).toMatchObject({
    path: 'schedule/cancel-holiday',
    body: { holidayId: 'h1' },
  });
});

test('a doctor may look but not change holidays', async ({ page }) => {
  await signInAs(page, ['doctor']);
  await hub(page);
  await page.goto('/#/appointments');
  await page.getByRole('tab', { name: 'Holidays' }).click();
  await expect(page.getByText('No holidays are coming up.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add holiday' })).toHaveCount(0);
});

test('with the hub out of reach, nothing on screen is claimed to be fresh', async ({ page }) => {
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  state.reachable = false;
  await page.goto('/#/appointments');
  await expect(page.getByText('The schedule could not be loaded.')).toBeVisible();
  state.reachable = true;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('region', { name: 'Dr. Arjun Deshpande' })).toBeVisible();

  // Saving a holiday asks for the list again; out of reach, what was typed stays.
  await page.getByRole('tab', { name: 'Holidays' }).click();
  state.reachable = false;
  await page.getByLabel(/^First day/).fill('2099-01-01');
  await page.getByLabel(/^Reason/).fill('Leave');
  await page.getByRole('button', { name: 'Add holiday' }).click();
  await expect(page.getByText('Nothing has been saved.')).toBeVisible();
  await expect(page.getByLabel(/^Reason/)).toHaveValue('Leave');
});
