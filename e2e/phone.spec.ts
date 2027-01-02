/**
 * The on-screen phone against the real hub, which simulates WhatsApp with demo data. Each browser
 * project writes from numbers of its own, so that they can run at once on one hub.
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { look } from './look.ts';

const PROJECTS = ['desktop-light', 'desktop-dark', 'android-light', 'iphone-dark'];

const ONE_PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

// A patient's phone is nobody's session.
test.use({ stubSignIn: false });

async function open(page: Page, project: string, serial: number) {
  const phone = `+9155599${String(PROJECTS.indexOf(project))}${String(serial).padStart(4, '0')}`;
  await page.goto('/#/phone');
  await expect(page.getByRole('heading', { name: 'Sahyadri Family Clinic (Demo)' })).toBeVisible();
  await page.getByLabel('Another number').fill(phone.slice(3));
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByLabel('Whose phone')).toHaveValue(phone);
  await expect(page.getByText('No messages yet.')).toBeVisible();
}

const say = async (page: Page, text: string) => {
  await page.getByLabel('Message').fill(text);
  await page.getByRole('button', { name: 'Send' }).click();
};
const sample = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Have the clinic send a sample' }).getByRole('button', { name });

test('a conversation: free messages after the patient writes, buttons, lists and files', async ({
  page,
}, info) => {
  await open(page, info.project.name, 1);
  const chat = page.getByRole('log', { name: 'Conversation' });

  await sample(page, 'Text').click();
  await expect(page.getByText('only a template may be sent.')).toBeVisible();

  await say(page, 'Namaste, is the clinic open?');
  await expect(chat.getByText('Namaste, is the clinic open?')).toBeVisible();
  await expect(chat.getByText('✓✓ Delivered')).toBeVisible();

  await sample(page, 'Buttons').click();
  await chat.getByRole('button', { name: 'Yes' }).click();
  await expect(chat.getByRole('listitem').filter({ hasText: '✓✓' }).last()).toContainText('Yes');

  await sample(page, 'List').click();
  await chat.getByRole('button', { name: 'See times' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '10:30 am' }).click();
  await expect(chat.getByRole('listitem').last()).toContainText('10:30 am');

  await sample(page, 'Document').click();
  const download = page.waitForEvent('download');
  await chat.getByRole('link', { name: 'Download demo-document.pdf' }).click();
  expect((await download).suggestedFilename()).toBe('demo-document.pdf');

  await page.getByLabel('Attach a photo or PDF').setInputFiles({
    name: 'reading.png',
    mimeType: 'image/png',
    // Well past what an ordinary write may carry, as a photo is. Bytes after a PNG are ignored.
    buffer: Buffer.concat([Buffer.from(ONE_PIXEL, 'base64'), Buffer.alloc(200_000)]),
  });
  await expect(chat.getByRole('img', { name: 'reading.png' })).toBeVisible();
  await look(page, info, 'phone');
});

test('with no signal, messages wait at both ends', async ({ page }, info) => {
  await open(page, info.project.name, 2);
  const chat = page.getByRole('log', { name: 'Conversation' });
  await say(page, 'Hello');
  await expect(chat.getByText('✓✓ Delivered')).toBeVisible();

  await page.getByLabel('This phone').selectOption({ label: 'No signal' });
  await say(page, 'Are you there?');
  await expect(chat.getByText('Waiting for signal')).toBeVisible();
  await sample(page, 'Buttons').click();
  await expect(page.getByText('1 message from the clinic has not reached')).toBeVisible();
  await expect(chat.getByRole('button', { name: 'Yes' })).toHaveCount(0);

  await page.getByLabel('This phone').selectOption({ label: 'Has signal' });
  await expect(chat.getByRole('button', { name: 'Yes' })).toBeVisible();
  await expect(chat.getByText('Waiting for signal')).toHaveCount(0);
});

test('says when the clinic computer cannot be reached, keeping what was shown', async ({
  page,
}, info) => {
  await open(page, info.project.name, 3);
  await say(page, 'Before the network dropped');
  const chat = page.getByRole('log', { name: 'Conversation' });
  await expect(chat.getByText('Before the network dropped')).toBeVisible();

  await page.route('**/api/dev/whatsapp/**', (route) => route.abort('internetdisconnected'));
  await expect(page.getByRole('alert')).toContainText('Not connected to the clinic computer');
  await expect(chat.getByText('Before the network dropped')).toBeVisible();
});
