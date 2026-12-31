/**
 * Signing in against the real hub, with codes read from the SMS simulator. The projects share one
 * hub and run at once, so each uses a staff member of its own: a number gets one code in 30 s.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';
import { totpCode, totpStep } from '../apps/server/src/auth/totp.ts';
import { expect, test } from './fixtures.ts';

test.use({ stubSignIn: false });

const STAFF: Record<string, [phone: string, name: string]> = {
  'desktop-light': ['5550000103', 'Sunita Jadhav'],
  'desktop-dark': ['5550000104', 'Rahul Pawar'],
  'android-light': ['5550000105', 'Imran Sayyed'],
  'iphone-dark': ['5550000106', 'Kavita More'],
};

async function accessible(page: Page) {
  // Dialogs may still be moving; contrast is judged on where they end up.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .exclude('[data-base-ui-focus-guard]')
    .analyze();
  expect(violations.map(({ id, help }) => `${id}: ${help}`)).toEqual([]);
}

/** A picture of the screen, kept with the test's results for a person to look at. */
async function look(page: Page, info: TestInfo, name: string) {
  await accessible(page);
  await page.screenshot({ path: info.outputPath(`${name.replaceAll(' ', '-')}.png`) });
}

async function codeSentTo(page: Page, phone: string) {
  const response = await page.request.get('/api/dev/messages');
  const messages = (await response.json()) as { to: string; text: string }[];
  return messages.findLast((message) => message.to === `+91${phone}`)?.text.slice(0, 6) ?? '';
}

async function signInWithCode(page: Page, phone: string) {
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByLabel('6-digit code')).toBeVisible();
  await page.getByLabel('6-digit code').fill(await codeSentTo(page, phone));
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('a code by text, then a PIN to switch back, then signed out for good', async ({
  page,
}, info) => {
  const [phone, name] = STAFF[info.project.name] ?? ['', ''];
  const account = page.getByRole('button', { name: `Account of ${name}` });
  await page.goto('/');
  await look(page, info, 'sign-in');

  await signInWithCode(page, phone);
  // The product's name must not be cut short to make room, on any phone.
  await expect(page.getByRole('button', { name: /^Connected/ })).toBeVisible();
  const title = page.locator('header p');
  expect(await title.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await account.click();
  await page.getByLabel('PIN for this computer').fill('7294');
  await page.getByRole('button', { name: 'Save PIN' }).click();
  await expect(page.getByText('PIN saved.')).toBeVisible();
  await look(page, info, 'account');
  await page.getByRole('button', { name: 'Switch person' }).click();

  const me = page.getByRole('button', { name });
  await look(page, info, 'quick sign-in');
  await me.click();
  await page.getByLabel(`PIN for ${name}`).fill('1111');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('That PIN is not right.')).toBeVisible();
  await page.getByLabel(`PIN for ${name}`).fill('7294');
  await page.getByRole('button', { name: 'Sign in' }).click();

  // Signing out works with the hub out of reach, and the hub is told when it is back.
  await expect(account).toBeVisible();
  await page.route('**/api/**', (route) => route.abort());
  await account.click();
  await page.getByRole('button', { name: 'Sign out and remove me from this computer' }).click();
  await expect(page.getByText('Cannot reach the clinic server.')).toBeVisible();
  await expect(account).toBeHidden();
  await look(page, info, 'signed out offline');
  await page.unroute('**/api/**');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Cannot reach the clinic server.')).toBeHidden();
  await expect(me).toBeHidden();
  await expect(account).toBeHidden();
});

test('the owner unlocks with an authenticator and can sign a device out', async ({
  page,
}, info) => {
  // An authenticator is added once per person, and the projects share the demo owner.
  test.skip(info.project.name !== 'desktop-light', 'one owner per hub');
  await page.goto('/');
  await signInWithCode(page, '5550000100');
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await page.getByRole('button', { name: 'Show the key' }).click();
  const key = await page.getByTestId('authenticator-key').innerText();
  await look(page, info, 'owner set-up');
  await page
    .getByLabel('Code from the app')
    .fill(totpCode(key.replaceAll(' ', ''), totpStep(new Date())));
  await page.getByRole('button', { name: 'Unlock owner actions' }).click();
  await expect(page.getByText('Owner actions are unlocked.')).toBeVisible();
  await look(page, info, 'devices');
  await page.keyboard.press('Escape');

  // The real log: what was just done is in it, and the hub finds its chain whole.
  await page.goto('/#/activity');
  const entries = page.getByRole('list', { name: 'Entries, newest first' });
  await expect(entries.getByText('Added an authenticator').first()).toBeVisible();
  await page.getByRole('button', { name: 'Check for tampering' }).click();
  await expect(page.getByText(/none altered or missing/)).toBeVisible();
  await look(page, info, 'activity log');

  // Setup saved to the real hub, with a logo, which its limits and security policy must allow.
  await page.goto('/#/settings');
  await expect(page.getByText('Setup is complete.')).toBeVisible();
  await page.getByRole('tab', { name: 'Letterhead' }).click();
  // One white pixel, padded past the size every other request is held to.
  const pixel = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
    'base64',
  );
  await page.getByLabel('Logo').setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: Buffer.concat([pixel, Buffer.alloc(100_000)]),
  });
  await page.getByRole('button', { name: 'Save letterhead' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await page.reload();
  await page.getByRole('tab', { name: 'Letterhead' }).click();
  const logo = page.getByRole('region', { name: 'How the page will look' }).locator('img');
  await expect(logo).toHaveJSProperty('naturalWidth', 1);
  await page.getByRole('button', { name: 'Account of Dr. Meera Kulkarni' }).click();

  // Its own device only: the other projects share this hub.
  const own = page.getByRole('listitem').filter({ hasText: 'this computer' });
  await own.getByRole('button', { name: 'Sign out device' }).click();
  await look(page, info, 'sign out device');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out device' }).click();
  await expect(page.getByLabel('Mobile number')).toBeVisible();
});

test('a number that is nobody’s is answered the same way and sent nothing', async ({ page }) => {
  await page.goto('/');
  const phone = `55599${String(Date.now()).slice(-5)}`;
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByLabel('6-digit code')).toBeVisible();
  expect(await codeSentTo(page, phone)).toBe('');
});

// The demo has nobody who works in two clinics, so the hub's answers are stood in for.
test('a number in two clinics chooses one, and is told when the code has run out', async ({
  page,
}, info) => {
  await page.route('**/api/auth/code', (route) => route.fulfill({ json: { status: 'sent' } }));
  await page.route('**/api/auth/verify', (route) => {
    const { clinicId } = route.request().postDataJSON() as { clinicId?: string };
    const clinics = [
      { clinicId: 'a', name: 'First Clinic' },
      { clinicId: 'b', name: 'Second Clinic' },
    ];
    return route.fulfill({
      json: clinicId ? { status: 'expired' } : { status: 'choose_clinic', clinics },
    });
  });
  await page.goto('/');
  await page.getByLabel('Mobile number').fill('5550000199');
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await look(page, info, 'choose clinic');

  await page.getByRole('button', { name: 'Second Clinic' }).click();
  await expect(page.getByRole('alert')).toHaveText('That code no longer works. Ask for a new one.');
  await page.getByRole('button', { name: 'Use another number' }).click();
  await expect(page.getByLabel('Mobile number')).toBeVisible();
});
