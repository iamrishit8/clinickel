/**
 * The queue with the hub's answers given here: every stage, what each is offered, a token asked for
 * while the hub is out of reach, and a copy that may only be read. The real hub is in `walk-in.ts`.
 */
import type { Page } from '@playwright/test';
import { expect, signInAs, test } from './fixtures.ts';
import { look } from './look.ts';

const branchId = '019b76da-a800-7000-8000-0000000000b1';
const staffId = '019b76da-a800-7000-8000-0000000000d1';
const doctor = 'Dr. Arjun Deshpande';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

const person = (number: number, fullName: string) => ({
  id: `019b76da-a800-7000-8000-0000000000e${String(number)}`,
  fullName,
  phone: `+91555000100${String(number)}`,
  sex: 'female',
  dateOfBirth: '1984-03-12',
  dateOfBirthEstimated: false,
  preferredLanguage: 'en',
  registeredAt: '2026-01-01T00:00:00.000Z',
});

const token = (number: number, fullName: string, status: string) => ({
  priority: 'none',
  wait:
    status === 'ready'
      ? { state: 'expected', from: 0, to: 10 }
      : status === 'waiting'
        ? { state: 'expected', from: 5, to: 20 }
        : null,
  priorityReason: null as string | null,
  turn: status === 'ready' || status === 'waiting' ? number - 1 : null,
  id: `019b76da-a800-7000-8000-0000000000a${String(number)}`,
  staffId,
  number,
  status,
  appointmentTime: number === 2 ? '10:15' : null,
  checkedInAt: new Date().toISOString(),
  patient: person(number, fullName),
  repeated: false,
});

async function hub(page: Page) {
  const state = {
    reachable: true,
    issuedHere: true,
    entries: [
      token(1, 'Asha Patil', 'consulting'),
      token(2, 'Meena Kulkarni', 'ready'),
      token(3, 'Lakshmi Venkataraghavan-Subramanian', 'waiting'),
      token(4, 'Farida Shaikh', 'done'),
    ],
    writes: [] as { path: string; body: Record<string, unknown> }[],
    // Nobody to tell, unless a test says so.
    delays: { date: today, issuedHere: true, doctors: [] as unknown[] },
  };
  const booked = {
    id: '019b76da-a800-7000-8000-0000000000c1',
    branchId,
    staffId,
    date: today,
    time: '11:00',
    status: 'booked',
    channel: 'phone',
    problem: null,
    patient: person(5, 'Sunita Rao'),
  };
  await page.route('**/api/site', (route) =>
    route.fulfill({ json: { clinicId: '019b76da-a800-7000-8000-00000000d300', url: '' } }),
  );
  await page.route('**/api/{identity,queue,patients}/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/api/', '');
    if (!state.reachable && !path.startsWith('identity/')) return route.abort();
    const answers: Record<string, unknown> = {
      'identity/clinic': { name: 'Clinic', branches: [{ id: branchId, name: 'K', active: true }] },
      'identity/setup': {
        hours: [],
        doctors: [{ staffId, fullName: doctor, active: true, profile: null }],
        schedules: [],
        letterhead: null,
      },
      'queue/day': {
        date: today,
        issuedHere: state.issuedHere,
        entries: state.entries,
        expected: [booked],
      },
      'queue/delays': state.delays,
      'patients/search': { patients: [person(6, 'Kavita Joshi')], more: false },
    };
    if (path in answers) return route.fulfill({ json: answers[path] });
    const body = request.postDataJSON() as Record<string, unknown>;
    state.writes.push({ path, body });
    if (path === 'queue/move') {
      state.entries = state.entries.map((one) =>
        one.id === body['entryId'] ? { ...one, status: body['to'] as string } : one,
      );
      return route.fulfill({ json: { result: null } });
    }
    if (path === 'queue/tell-delay') {
      return route.fulfill({ json: { result: { queued: 2, toPhone: 1 } } });
    }
    if (path === 'queue/priority') {
      // As the hub would answer for an emergency: first to be called.
      state.entries = state.entries.map((one) =>
        one.id === body['entryId']
          ? {
              ...one,
              priority: body['to'] as string,
              priorityReason: body['reason'] as string,
              turn: 1,
            }
          : { ...one, turn: one.turn && one.turn + 1 },
      );
      return route.fulfill({ json: { result: null } });
    }
    return route.fulfill({ json: { result: { entryId: 'new', number: 5 } } });
  });
  return state;
}

const row = (page: Page, name: string) => page.getByRole('listitem', { name });

test('each patient is moved along, one at a time with the doctor', async ({ page }, info) => {
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  await page.goto('/#/queue');

  const ready = row(page, 'Token 2 Meena Kulkarni');
  await expect(ready).toContainText('Ready for the doctor · Booked for 10:15');
  await expect(ready.getByRole('button', { name: 'To doctor' })).toBeDisabled();
  await expect(ready).toContainText('Expected wait: 0–10 min');
  await expect(page.getByText(/Waits are estimates/)).toBeVisible();
  await look(page, info, 'queue');

  await ready.getByRole('button', { name: 'Patient’s code for Meena Kulkarni' }).click();
  const code = page.getByRole('dialog', { name: 'Token 2' });
  await expect(code.getByRole('img', { name: 'QR code' })).toBeVisible();
  await look(page, info, 'token-code');
  await page.keyboard.press('Escape');
  await expect(code).toBeHidden();

  await row(page, 'Token 1 Asha Patil').getByRole('button', { name: 'Done' }).click();
  await ready.getByRole('button', { name: 'To doctor' }).click();
  await expect(ready).toContainText('With the doctor');
  expect(state.writes.map(({ body }) => [body['from'], body['to']])).toEqual([
    ['consulting', 'done'],
    ['ready', 'consulting'],
  ]);
});

test('an emergency is marked with a reason and goes to the front', async ({ page }, info) => {
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  await page.goto('/#/queue');

  const waiting = row(page, 'Token 3 Lakshmi Venkataraghavan-Subramanian');
  await waiting.getByRole('button', { name: 'Priority' }).click();
  const dialog = page.getByRole('dialog', { name: /Priority for Lakshmi/ });
  await dialog.getByRole('button', { name: 'Save priority' }).click();
  await expect(dialog).toContainText('Write at least 3 letters.');
  await dialog.getByLabel('Reason').fill('Chest pain');
  await look(page, info, 'priority');
  await dialog.getByRole('button', { name: 'Save priority' }).click();

  await expect(dialog).toBeHidden();
  await expect(waiting).toContainText('Emergency: Chest pain');
  await expect(waiting).toContainText('Next in turn');
  await expect(page.getByText(/Emergencies are called first/)).toBeVisible();
  await look(page, info, 'queue-priority');
  // Those still to go in follow the order of calling, not their numbers.
  const names = page.getByRole('region', { name: doctor }).getByRole('listitem');
  await expect(names.nth(1)).toContainText('Lakshmi');
  await expect(names.nth(2)).toContainText('Meena');
  expect(state.writes.at(-1)?.body).toMatchObject({
    from: 'none',
    to: 'emergency',
    reason: 'Chest pain',
  });
});

test('says why no wait is estimated', async ({ page }) => {
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  const one = token(3, 'Asha Patil', 'waiting');
  Object.assign(one, { wait: { state: 'not_started' } });
  state.entries = [one];
  await page.goto('/#/queue');
  await expect(page.getByText(/nobody has been called today/)).toBeVisible();
  await expect(page.getByText(/Expected wait/)).toHaveCount(0);
});

test('a token is given to someone found, and to someone booked', async ({ page }) => {
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  await page.goto('/#/queue');
  const give = page.getByRole('region', { name: 'Give a token' });
  await give.getByLabel('Patient’s phone number or name').fill('Kavita');
  await give.getByRole('button', { name: 'Search', exact: true }).click();
  await give.getByRole('button', { name: 'Choose Kavita Joshi' }).click();
  await give.getByRole('button', { name: 'Give token' }).click();
  await expect(give.getByRole('status')).toHaveText(`Token 5: Kavita Joshi, for ${doctor}.`);

  await page.getByRole('button', { name: 'Sunita Rao has arrived' }).click();
  await expect(give.getByRole('status')).toContainText('Sunita Rao');
  // The highest number seen goes along, for a hub that has lost some.
  expect(state.writes.map(({ body }) => body['lastNumber'])).toEqual([4, 5]);
});

test('with the hub out of reach a token waits on the device', async ({ page }, info) => {
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  await page.goto('/#/queue');
  await expect(row(page, 'Token 1 Asha Patil')).toBeVisible();

  state.reachable = false;
  const give = page.getByRole('region', { name: 'Give a token' });
  await give.getByLabel('Patient’s phone number or name').fill('Farida');
  await give.getByRole('button', { name: 'Search', exact: true }).click();
  // Found among the copies kept from the queue.
  await give.getByRole('button', { name: 'Choose Farida Shaikh' }).click();
  await give.getByRole('button', { name: 'Give token' }).click();
  await expect(give.getByRole('status')).toContainText('Saved on this device: Farida Shaikh');
  await expect(page.getByRole('region', { name: 'Waiting for a number' })).toContainText(
    'Farida Shaikh',
  );
  // The screen asks every five seconds, as long as the usual wait for a check.
  await expect(page.getByText(/This queue was loaded earlier/)).toBeVisible({ timeout: 10_000 });
  // A time worked out before the hub was lost is not left on screen.
  await expect(page.getByText(/Expected wait/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Review' }).click();
  await expect(page.getByRole('dialog')).toContainText('No number yet');
  await look(page, info, 'waiting');
  await page.keyboard.press('Escape');

  state.reachable = true;
  await expect(page.getByRole('region', { name: 'Waiting for a number' })).toBeHidden({
    timeout: 20_000,
  });
  // The log is also told which records were seen while away.
  // Sent on its own, so it may arrive after the token has its number.
  await expect
    .poll(() => state.writes.map(({ path }) => path).sort(), { timeout: 20_000 })
    .toEqual(['patients/viewed', 'queue/check-in']);
});

test('a copy in the cloud is only read where a hub gives the tokens', async ({ page }) => {
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  state.issuedHere = false;
  await page.goto('/#/queue');
  await expect(page.getByText(/This copy is only for reading/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Give a token' })).toBeHidden();
  await expect(row(page, 'Token 1 Asha Patil').getByRole('button')).toHaveCount(0);
});

test('a device made the waiting-room screen is signed out and shows it', async ({ page }) => {
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  const ended: unknown[] = [];
  await page.route('**/api/auth/end', (route) => {
    ended.push(route.request().postDataJSON());
    // From here the hub knows of nobody signed in on this device.
    void page.route('**/api/auth/session', (next) =>
      next.fulfill({ json: { identity: null, people: [] } }),
    );
    return route.fulfill({ json: { status: 'ended' } });
  });
  await page.route('**/api/queue/screens', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/queue/add-screen', (route) => {
    state.writes.push({ path: 'add-screen', body: route.request().postDataJSON() as never });
    return route.fulfill({ json: { result: { screenId: 's', clinicId: 'c' } } });
  });
  await page.route('**/api/tv/board', (route) =>
    route.fulfill({
      json: {
        clinicName: 'Clinic',
        branchName: 'K',
        date: today,
        now: new Date().toISOString(),
        languages: 'en',
        doctors: [],
        calls: [],
      },
    }),
  );
  await page.goto('/#/queue');
  await page.getByRole('button', { name: 'Waiting-room screen' }).click();
  await page.getByRole('button', { name: 'This device is the screen' }).click();

  await expect(page.getByText('No one is waiting.')).toBeVisible();
  await expect.poll(() => ended).toEqual([{ forget: true }]);
  // The secret stays on the device: the hub is given only its hash.
  const kept = await page.evaluate(() => localStorage.getItem('clinickel.screen') ?? '');
  const { secret } = JSON.parse(kept) as { secret: string };
  expect(JSON.stringify(state.writes)).not.toContain(secret);
  expect(await page.evaluate(() => localStorage.getItem('clinickel.identity'))).toBeNull();
});

const recipient = (id: number, name: string, status: string, why: string | null) => ({
  id: `019b76da-a800-7000-8000-0000000000f${String(id)}`,
  name,
  phone: `+91555000100${String(id)}`,
  appointmentTime: id === 3 ? null : '10:15',
  number: id === 3 ? 3 : null,
  status,
  why,
  minutes: 30,
});

const late = (session: object) => [
  {
    staffId,
    name: doctor,
    sessions: [
      {
        starts: '09:00',
        ends: '13:00',
        seemsLate: false,
        booked: 2,
        waiting: 1,
        told: null,
        recipients: [],
        ...session,
      },
    ],
  },
];

test('patients are told that a doctor is late, and who must be phoned', async ({ page }, info) => {
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  state.delays.doctors = late({ seemsLate: true });
  await page.goto('/#/queue');

  const alerts = page.getByRole('region', { name: 'Running late' });
  await expect(alerts).toContainText('This session has begun and nobody has been called.');
  await alerts.getByRole('button', { name: `Tell patients of ${doctor}` }).click();
  const dialog = page.getByRole('dialog', { name: `Tell patients of ${doctor}` });
  await expect(dialog).toContainText('Booked, not arrived: 2. Waiting with a token: 1.');
  // Nobody has heard of a delay, so there is none to take back.
  await expect(dialog.getByRole('option', { name: 'On time again' })).toHaveCount(0);
  await dialog.getByLabel('How late').selectOption('45');
  await look(page, info, 'late-tell');

  state.delays.doctors = late({
    told: { minutes: 45, at: new Date().toISOString() },
    recipients: [
      recipient(1, 'Asha Patil', 'sent', null),
      recipient(2, 'Lakshmi Venkataraghavan-Subramanian', 'not_sent', 'no_consent'),
      recipient(3, 'Meena Kulkarni', 'queued', null),
    ],
  });
  await dialog.getByRole('button', { name: 'Send alert' }).click();
  await expect(dialog).toBeHidden();
  expect(state.writes.at(-1)).toEqual({
    path: 'queue/tell-delay',
    body: { branchId, staffId, date: today, session: '09:00', minutes: 45 },
  });
  await expect(alerts.getByRole('status')).toHaveText(
    'Alert saved. Texts to send: 2. To phone: 1.',
  );
  await expect(alerts).toContainText('There may be no internet');
  await alerts.getByText('Patients told or to phone (3)').click();
  await expect(alerts).toContainText('Phone them: has not agreed to messages');
  await expect(alerts.getByRole('link', { name: '+915550001002' })).toHaveAttribute(
    'href',
    'tel:+915550001002',
  );
  await look(page, info, 'late-told');
});

test('no alert is sent while the hub is out of reach', async ({ page }) => {
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  state.delays.doctors = late({ seemsLate: true });
  await page.goto('/#/queue');
  const alerts = page.getByRole('region', { name: 'Running late' });
  const tell = alerts.getByRole('button', { name: `Tell patients of ${doctor}` });
  await tell.click();
  const dialog = page.getByRole('dialog', { name: `Tell patients of ${doctor}` });
  state.reachable = false;
  await dialog.getByRole('button', { name: 'Send alert' }).click();
  await expect(dialog.getByRole('alert')).toContainText('phone the patients');
  await page.keyboard.press('Escape');

  await expect(alerts).toContainText('Alerts cannot be sent', { timeout: 20_000 });
  await expect(tell).toBeDisabled();
});

/** The print dialog cannot be driven, so what was asked for is counted and read as paper. */
const countPrints = (page: Page) =>
  page.addInitScript(() => {
    window.print = () => {
      document.body.dataset['prints'] = String(Number(document.body.dataset['prints'] ?? 0) + 1);
    };
  });

test('the desk sees the day, marks an arrival and prints the slip', async ({ page }, info) => {
  await signInAs(page, ['receptionist']);
  await countPrints(page);
  const state = await hub(page);
  state.entries = state.entries.map((one) =>
    one.number === 2 ? { ...one, priority: 'emergency', turn: 1 } : one,
  );
  await page.goto('/#/today');

  const card = page.getByRole('region', { name: doctor });
  await expect(card).toContainText('With the doctor: Token 1 · Asha Patil');
  await expect(card).toContainText('Next: Token 2 · Meena Kulkarni · Emergency');
  await expect(card).toContainText('2 waiting · 1 seen · 1 not here yet');
  await expect(card).toContainText('Emergencies waiting: 1');
  await expect(page.getByRole('group', { name: 'Seen' })).toContainText('1');
  await look(page, info, 'day');

  await page.getByRole('button', { name: 'Sunita Rao has arrived' }).click();
  await expect(page.getByText(`Token 5: Sunita Rao, for ${doctor}.`)).toBeVisible();
  expect(state.writes.map((one) => one.path)).toEqual(['queue/check-in']);

  await page.getByRole('button', { name: 'Print token' }).click();
  await expect(page.locator('body')).toHaveAttribute('data-prints', '1');
  await page.emulateMedia({ media: 'print' });
  const slip = page.locator('.ck-slip');
  await expect(slip).toBeVisible();
  await expect(slip).toContainText('Sunita R.');
  await expect(slip).not.toContainText('Rao');
  await expect(slip).toContainText(doctor);
  await expect(slip).toContainText('Booked for 11:00');
  await expect(slip.getByRole('img', { name: 'QR code' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeHidden();
  await page.screenshot({ path: info.outputPath('slip.png'), fullPage: true });

  await page.emulateMedia({ media: 'screen' });
  await expect(slip).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(slip).toHaveCount(0);
});

test('with the hub away a slip can be printed again, and no new number is made up', async ({
  page,
}) => {
  await signInAs(page, ['receptionist']);
  await countPrints(page);
  const state = await hub(page);
  await page.goto('/#/queue');
  await expect(row(page, 'Token 2 Meena Kulkarni')).toBeVisible();
  state.reachable = false;

  await expect(page.getByText(/Could not refresh/)).toBeVisible({ timeout: 15_000 });
  await row(page, 'Token 2 Meena Kulkarni')
    .getByRole('button', { name: 'Print token for Meena Kulkarni' })
    .click();
  await expect(page.locator('.ck-slip')).toContainText('Meena K.');
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));

  await page.getByRole('button', { name: 'Sunita Rao has arrived' }).click();
  await expect(page.getByText(/Saved on this device: Sunita Rao/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print token', exact: true })).toHaveCount(0);
});

test('with the hub away the day stays, marked as earlier, and an arrival is kept', async ({
  page,
}) => {
  await signInAs(page, ['receptionist']);
  const state = await hub(page);
  await page.goto('/#/today');
  await expect(page.getByRole('region', { name: doctor })).toBeVisible();
  state.reachable = false;

  await expect(page.getByText(/Could not refresh/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('region', { name: doctor })).toContainText('Asha Patil');
  await page.getByRole('button', { name: 'Sunita Rao has arrived' }).click();
  await expect(page.getByText(/Saved on this device: Sunita Rao/)).toBeVisible();
  await expect(page.getByText('Tokens waiting for a number: 1')).toBeVisible();
  // Tapped again while it waits: still one request.
  await page.getByRole('button', { name: 'Sunita Rao has arrived' }).click();
  await expect(page.getByText(/Saved on this device: Sunita Rao/)).toBeVisible();
  await expect(page.getByText('Tokens waiting for a number: 1')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print token', exact: true })).toHaveCount(0);
});
