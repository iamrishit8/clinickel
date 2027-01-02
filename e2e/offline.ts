/**
 * The device's outbox and kept records against the real hub. "The hub is out of reach" is made by
 * dropping the device's requests to it. It runs inside the patients test, on one sign-in, since a
 * person can be signed in only so often. Offline reload of the app itself is in `hub.spec.ts`.
 */
import type { Page, TestInfo } from '@playwright/test';
import { expect } from './fixtures.ts';

type Look = (page: Page, info: TestInfo, name: string) => Promise<void>;

async function cutOff(page: Page) {
  await page.route('**/api/**', (route) => route.abort());
  await page.route('**/health/**', (route) => route.abort());
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
}

async function reconnect(page: Page) {
  await page.unroute('**/api/**');
  await page.unroute('**/health/**');
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
}

export async function throughAnOutage(
  page: Page,
  info: TestInfo,
  look: Look,
  { family, phone }: { family: string; phone: string },
) {
  const [first, second] = [`Sunil ${family}`, `Meena ${family}`];
  const dialog = page.getByRole('dialog', { name: 'Register patient' });
  const heading = (name: string) => page.getByRole('heading', { level: 2, name });
  const banner = (text: string) => page.getByRole('status').filter({ hasText: text });
  const open = async () => {
    await page.getByRole('button', { name: 'Register patient' }).click();
  };
  const fill = async (name: string, sex: string, age: string) => {
    await dialog.getByLabel(/^Mobile number/).fill(phone);
    // A dialog still opening can move the cursor as a name is typed, and the name is lost.
    await expect(async () => {
      await dialog.getByLabel(/^Full name/).fill(name);
      await expect(dialog.getByLabel(/^Full name/)).toHaveValue(name, { timeout: 500 });
    }).toPass();
    await dialog.getByLabel(/^Sex/).selectOption(sex);
    await dialog.getByLabel('Age in years').fill(age);
  };
  const register = () => dialog.getByRole('button', { name: 'Register patient' }).click();
  // A fresh load, so that no earlier search is still in the box.
  await page.goto('/#/patients');
  await page.reload();

  // One patient opened while all is well, so that the device has a copy.
  await open();
  await fill(first, 'male', '50');
  await register();
  await expect(heading(first)).toBeVisible();
  await page.getByRole('link', { name: 'Back to search' }).click();

  await expect(page.getByLabel('Mobile number or name')).toHaveValue('');
  await cutOff(page);
  await expect(page.getByText('Only patients recently opened here are shown.')).toBeVisible();

  // A new patient is kept on the device, and said to be.
  await open();
  await fill(second, 'female', '47');
  await register();
  await expect(dialog).toBeHidden();
  await expect(banner('1 entry is waiting to be sent.')).toBeVisible();
  // So is the same one again, which the hub will question.
  await open();
  await fill(second, 'female', '47');
  await register();
  await expect(banner('2 entries are waiting to be sent.')).toBeVisible();
  await expect(dialog).toBeHidden();

  // The copy opens, says its age, and takes a change.
  await page.getByRole('link', { name: first }).click();
  await expect(heading(first)).toBeVisible();
  await expect(page.getByText(/Copy saved on this device/)).toBeVisible();
  await expect(page.getByText('Consent: Not checked.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Edit details' }).click();
  const form = page.getByRole('dialog', { name: 'Edit details' });
  await form.getByLabel('Age in years').fill('51');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toBeHidden();
  await expect(page.getByText('About 51 years')).toBeVisible();
  await expect(page.getByText('Changes shown here are waiting to be sent.')).toBeVisible();
  await look(page, info, 'offline-record');

  await page.getByRole('button', { name: 'Review' }).click();
  const waiting = page.getByRole('list', { name: 'Waiting to be sent' });
  await expect(waiting.getByRole('listitem')).toHaveCount(3);
  await look(page, info, 'outbox');
  await page.keyboard.press('Escape');

  // Back on the network: the change and one registration go, the second one is questioned.
  await reconnect(page);
  await expect(banner('1 entry needs your attention.')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('About 51 years')).toBeVisible();
  await expect(page.getByText(/Copy saved on this device/)).toBeHidden();

  await page.getByRole('button', { name: 'Review' }).click();
  await expect(waiting.getByRole('listitem')).toHaveCount(1);
  await expect(waiting.getByText('may already be registered')).toBeVisible();
  await waiting.getByRole('button', { name: 'Show the existing records' }).click();
  await expect(waiting.getByRole('link', { name: second })).toBeVisible();
  await look(page, info, 'refused');
  await waiting.getByRole('button', { name: 'Throw away' }).click();
  await page.getByRole('button', { name: 'Throw away' }).last().click();
  await expect(page.getByText('Everything has been sent.')).toBeVisible();
  await page.keyboard.press('Escape');

  // Once each on the hub.
  await page.getByRole('link', { name: 'Back to search' }).click();
  await page.getByLabel('Mobile number or name').fill(phone);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Patients found' }).getByRole('link')).toHaveCount(2);

  // Signing out removes the kept copies.
  await page.getByRole('button', { name: /^Account of/ }).click();
  await page.getByRole('button', { name: 'Sign out and remove me from this computer' }).click();
  await expect(page.getByLabel('Mobile number')).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            indexedDB.open('clinickel').onsuccess = (event) => {
              const db = (event.target as IDBOpenDBRequest).result;
              const count = db.transaction('records').objectStore('records').count();
              count.onsuccess = () => resolve(count.result);
            };
          }),
      ),
    )
    .toBe(0);
}
