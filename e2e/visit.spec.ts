/**
 * The public pages on a patient's phone. Booking runs against the real server, which serves them
 * here as it does only with demo data; the token's stages are given here.
 */
import type { Page } from '@playwright/test';
import { expect, OWNER, signInAs, test } from './fixtures.ts';
import { look } from './look.ts';

test.use({ stubSignIn: false });

const { clinicId } = OWNER;
const visitId = '019b76da-a800-7000-8000-0000000000a1';

async function codeFor(page: Page, phone: string) {
  const response = await page.request.get('/api/dev/messages');
  const sent = (await response.json()) as { to: string; text: string }[];
  return sent.findLast((one) => one.to === `+91${phone}`)?.text.slice(0, 6) ?? '';
}

test('a visit is booked from the door’s code', async ({ page }, info) => {
  // Each browser books its own day and number, as they run at once against one clinic.
  const which = ['desktop-light', 'desktop-dark', 'android-light', 'iphone-dark'].indexOf(
    info.project.name,
  );
  const phone = `555000800${String(which)}`;
  await page.goto(`/visit.html#/book/${clinicId}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Sahyadri');

  const day = page.getByLabel('Day');
  const date = await day
    .locator('option')
    .nth(which + 1)
    .getAttribute('value');
  await day.selectOption(date ?? '');
  await page.getByRole('button', { name: '10:00', exact: true }).click();
  await page.getByLabel('Your mobile number').fill(phone);
  await look(page, info, 'booking');
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await expect(page.getByLabel('6-digit code sent to your phone')).toBeVisible();
  await page.getByLabel('6-digit code sent to your phone').fill(await codeFor(page, phone));
  await page.getByRole('button', { name: 'Check the code' }).click();

  await page.getByLabel('Patient’s full name').fill(`Online Patient ${String(which)}`);
  await page.getByLabel('Sex').selectOption('female');
  await page.getByLabel('Age in years').fill('9');
  await expect(page.getByText(/a parent or guardian must agree/)).toBeVisible();
  await page.getByLabel('Parent’s or guardian’s name').fill('Their Mother');
  await page.getByLabel('I agree to this').check();
  await look(page, info, 'booking-details');

  // Out of reach: nothing is booked, and the page says so. Pressing again books once.
  await page.route('**/api/public/book', (route) => route.abort());
  await page.getByRole('button', { name: 'Book', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('the booking is not confirmed');
  await page.unroute('**/api/public/book');
  await page.getByRole('button', { name: 'Book', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Your visit is booked' })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`#/v/${clinicId}/`));
  await look(page, info, 'booked');

  await page.goto(`/visit.html#/book/${clinicId}`);
  await expect(page.getByRole('region', { name: 'Your bookings on this phone' })).toBeVisible();
});

const status = {
  clinicName: 'Sahyadri Family Clinic (Demo)',
  branch: { id: '019b76da-a800-7000-8000-0000000000b1', name: 'Kothrud', phone: '+912055500100' },
  doctor: 'Dr. Arjun Deshpande',
  date: '2027-01-04',
  time: null,
  state: 'token',
  token: {
    number: 12,
    status: 'waiting',
    ahead: 3,
    nowSeeing: 8,
    wait: { state: 'expected', from: 15, to: 30 },
  },
  behind: false,
  asOf: '2027-01-04T04:30:00.000Z',
};

test('a token is followed, and dated once the server is out of reach', async ({ page }, info) => {
  const state = { reachable: true, answer: status };
  await page.route('**/api/public/status', (route) =>
    state.reachable ? route.fulfill({ json: state.answer }) : route.abort(),
  );
  await page.clock.install();
  await page.goto(`/visit.html#/v/${clinicId}/${visitId}`);
  const token = page.getByRole('region', { name: 'Your token' });
  await expect(token).toContainText('12');
  await expect(token).toContainText('3 patients are to be seen before you.');
  await expect(token).toContainText('The doctor is now seeing token 8.');
  await expect(token).toContainText('Expected wait: 15–30 min');
  await look(page, info, 'token');

  state.reachable = false;
  await page.clock.runFor(16_000);
  await expect(page.getByRole('status')).toContainText('Could not refresh');
  await expect(token).toContainText('12');
  await expect(token).not.toContainText('before you');
  await expect(token).not.toContainText('Expected wait');

  // The clinic's own internet is down: the cloud says how old its copy is.
  state.reachable = true;
  state.answer = { ...status, behind: true };
  await page.clock.runFor(16_000);
  await expect(page.getByRole('status')).toContainText('has not been in touch since');
  await expect(token).not.toContainText('Expected wait');
  await look(page, info, 'token-old');

  await page.getByLabel('Language').selectOption('hi');
  await expect(page.getByText('आपका टोकन').first()).toBeVisible();
  await look(page, info, 'token-hindi');
});

test('the desk has a code for the door to print', async ({ page }, info) => {
  await signInAs(page, ['receptionist']);
  await page.route('**/api/identity/clinic', (route) =>
    route.fulfill({
      json: {
        name: 'Sahyadri Family Clinic (Demo)',
        branches: [{ id: status.branch.id, name: 'Kothrud', active: true }],
      },
    }),
  );
  await page.route('**/api/site', (route) =>
    route.fulfill({ json: { clinicId, url: 'https://clinic.example' } }),
  );
  await page.goto(`/#/door/${status.branch.id}`);
  await expect(page.getByRole('img', { name: 'QR code' })).toBeVisible();
  await expect(page.getByText(`https://clinic.example/visit.html#/book/${clinicId}`)).toBeVisible();
  await look(page, info, 'door');
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('button', { name: 'Print' })).toBeHidden();
});
