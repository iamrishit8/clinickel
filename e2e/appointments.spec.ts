/**
 * The appointment book with the hub's answers given here: attendance, bookings that have lost their
 * place, what each role is offered, and the hub out of reach. Booking itself runs against the real
 * hub in `booking.ts`.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';
import { expect, signInAs, test } from './fixtures.ts';

async function look(page: Page, info: TestInfo, name: string) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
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
    expect(wider, `${name} scrolls sideways`).toBe(false);
    await page.screenshot({
      path: info.outputPath(`${name}-${colorScheme}.png`),
      fullPage: true,
    });
  }
}

const branchId = '019b76da-a800-7000-8000-0000000000b1';
const staffId = '019b76da-a800-7000-8000-0000000000d1';
const sessions = [1, 2, 3, 4, 5, 6, 7].map((day) => ({
  day,
  starts: '00:00',
  ends: '01:00',
  slotMinutes: 15,
  walkInQuota: 0,
  onlineQuota: 0,
}));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

const booking = {
  id: '019b76da-a800-7000-8000-0000000000a1',
  branchId,
  staffId,
  date: today,
  // The first minute of today has always come.
  time: '00:00',
  status: 'booked',
  channel: 'phone',
  problem: null as string | null,
  patient: {
    id: '019b76da-a800-7000-8000-0000000000e1',
    fullName: 'Asha Patil',
    phone: '+915550001000',
    sex: 'female',
    dateOfBirth: '1984-03-12',
    dateOfBirthEstimated: false,
    preferredLanguage: 'en',
    registeredAt: '2026-01-01T00:00:00.000Z',
  },
};

async function hub(page: Page) {
  const state = {
    reachable: true,
    day: [{ ...booking }],
    toMove: [] as object[],
    writes: [] as { path: string; body: Record<string, unknown> }[],
  };
  await page.route('**/api/{identity,schedule,appointments}/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/', '');
    if (!state.reachable && path.startsWith('appointments/')) return route.abort();
    const answers: Record<string, unknown> = {
      'identity/clinic': { name: 'Clinic', branches: [{ id: branchId, name: 'K', active: true }] },
      'identity/setup': {
        hours: [],
        doctors: [{ staffId, fullName: 'Dr. Arjun Deshpande', active: true, profile: null }],
        schedules: [{ staffId, branchId, sessions }],
        letterhead: null,
      },
      'schedule/holidays': [],
      'appointments/day': state.day,
      'appointments/to-move': state.toMove,
    };
    if (path in answers) return route.fulfill({ json: answers[path] });
    const body = request.postDataJSON() as Record<string, unknown>;
    state.writes.push({ path, body });
    const status = body['noShow'] ? 'no_show' : 'booked';
    state.day = [{ ...booking, status }];
    return route.fulfill({ json: { result: null } });
  });
  return state;
}

test('the desk records who did not come, and takes it back', async ({ page }, info) => {
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  await page.goto('/#/appointments');
  const row = page.getByRole('listitem', { name: '00:00 Asha Patil' });
  await row.getByRole('button', { name: 'Did not come' }).click();
  await expect(row.getByRole('button', { name: 'They did come' })).toBeVisible();
  await look(page, info, 'no-show');
  await row.getByRole('button', { name: 'They did come' }).click();
  await expect(row.getByRole('button', { name: 'Did not come' })).toBeVisible();
  expect(state.writes.map(({ path, body }) => [path, body['noShow']])).toEqual([
    ['appointments/mark', true],
    ['appointments/mark', false],
  ]);
});

test('bookings that lost their place are listed to be moved', async ({ page }, info) => {
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  state.toMove = [
    { ...booking, date: '2099-01-01', problem: 'holiday' },
    { ...booking, id: 'second', date: '2099-01-02', problem: 'clash' },
  ];
  await page.goto('/#/appointments');
  await page.getByRole('tab', { name: 'To move (2)' }).click();
  const list = page.getByRole('list', { name: 'To move' });
  await expect(list.getByText('The doctor is away that day. Give a new time.')).toBeVisible();
  await expect(list.getByText('Two patients are booked into this slot.')).toBeVisible();
  await look(page, info, 'to-move');
});

test('a booking at a branch since closed can be moved to an open one', async ({ page }) => {
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  const soon = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
    new Date(Date.now() + 2 * 86_400_000),
  );
  state.toMove = [{ ...booking, branchId: 'closed', date: soon, problem: 'no_slot' }];
  await page.goto('/#/appointments');
  await page.getByRole('tab', { name: 'To move (1)' }).click();
  await page.getByRole('list', { name: 'To move' }).getByRole('button', { name: 'Move' }).click();
  const moving = page.getByRole('dialog', { name: 'Move Asha Patil’s appointment' });
  await moving.getByRole('group', { name: 'Free times' }).getByRole('button').first().click();
  await moving.getByRole('button', { name: 'Move' }).click();
  await expect(moving).toBeHidden();
  expect(state.writes.at(-1)?.body['branchId']).toBe(branchId);
});

test('with the hub out of reach, no slot is called free', async ({ page }, info) => {
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  state.reachable = false;
  await page.goto('/#/appointments');
  await expect(
    page.getByText('Bookings could not be loaded, so free slots are not known.'),
  ).toBeVisible();
  await expect(page.getByRole('list', { name: 'Slots from 00:00–01:00' })).toBeVisible();
  await expect(page.getByRole('list', { name: /^Free slots/ })).toHaveCount(0);
  await look(page, info, 'unreachable');
  await page.getByRole('tab', { name: 'To move' }).click();
  await expect(page.getByText(/^Not checked/)).toBeVisible();

  state.reachable = true;
  await page.getByRole('tab', { name: 'Day', exact: true }).click();
  // Today's slots in the first hour have passed.
  await page.getByLabel('Date').fill('2099-01-01');
  await expect(page.getByRole('list', { name: /^Free slots/ })).toBeVisible();
});

test('those who do not run the book are offered none of it', async ({ page }) => {
  await signInAs(page, ['pharmacist']);
  await hub(page);
  await page.goto('/#/appointments');
  // Sections a role has no use for do not open at all; whichever shows, no booking does.
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Book', exact: true })).toHaveCount(0);
  await expect(page.getByText('Asha Patil')).toHaveCount(0);
});
