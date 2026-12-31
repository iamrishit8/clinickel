/** Setting up a clinic device (3.1). */
import AxeBuilder from '@axe-core/playwright';
import { chromium } from '@playwright/test';
import { createHash, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from './fixtures.ts';

const HTTPS_PORT = 3543;
const FAKE_CAMERA = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];

test('shows how to trust the hub, and claims nothing it has not checked', async ({ page }) => {
  await page.goto('/#/connect');

  await expect(page.getByRole('heading', { name: 'Set up this device' })).toBeVisible();
  await expect(page.getByText(/^([0-9A-F]{2} ){31}[0-9A-F]{2}$/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download certificate' })).toBeVisible();
  const camera = page.getByRole('listitem').filter({ hasText: 'Camera' });
  await expect(camera).toContainText('Not checked');

  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((violation) => violation.id)).toEqual([]);
  }
});

test('gives only the certificate to a device that does not trust the hub yet', async ({ page }) => {
  // What a browser reports on plain HTTP from another device.
  await page.addInitScript(() =>
    Object.defineProperty(window, 'isSecureContext', { value: false }),
  );
  await page.goto('/');

  await expect(page.getByText('does not trust the clinic’s computer yet')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download certificate' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Device check' })).toHaveCount(0);
});

test('says why the camera did not open', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException('no', 'NotAllowedError'));
  });
  await page.goto('/#/connect');
  await page.getByRole('button', { name: 'Test camera' }).click();

  await expect(page.getByRole('alert')).toContainText('Camera access was refused');
  await expect(page.getByRole('listitem').filter({ hasText: 'Camera' })).toContainText('Failed');
});

test('over the hub’s own HTTPS the app installs, keeps itself and opens the camera', async ({
  request,
}, info) => {
  // One Chromium is enough: the trust it stands in for is each real device's own to prove.
  test.skip(info.project.name !== 'desktop-light');
  const { secureUrls } = (await (await request.get('/connect/info.json')).json()) as {
    secureUrls: string[];
  };
  const name = new URL(secureUrls[0] ?? '').hostname;
  const certificate = new X509Certificate(readFileSync('apps/server/.data/e2e/tls/server.crt'));
  const trusted = createHash('sha256')
    .update(certificate.publicKey.export({ type: 'spki', format: 'der' }))
    .digest('base64');
  // Trusts this one key, in this one browser, in place of installing the authority on the
  // computer running the tests. The hub is reached by a network name, not as `localhost`.
  const browser = await chromium.launch({
    args: [
      ...FAKE_CAMERA,
      `--ignore-certificate-errors-spki-list=${trusted}`,
      `--host-resolver-rules=MAP ${name} 127.0.0.1`,
    ],
  });
  try {
    const page = await browser.newPage();
    await page.goto(`https://${name}:${HTTPS_PORT}/#/connect`);

    const row = (label: string) => page.getByRole('listitem').filter({ hasText: label });
    await expect(row('Keeps the app for offline use')).toContainText('Passed');
    await page.getByRole('button', { name: 'Test camera' }).click();
    await expect(row('Camera')).toContainText('Passed');
    await expect(row('Camera')).toContainText(/\d+ × \d+ pixels/);
    await page.getByRole('button', { name: 'Stop camera' }).click();

    const devtools = await page.context().newCDPSession(page);
    const { installabilityErrors } = await devtools.send('Page.getInstallabilityErrors');
    // A test profile is private, which Chrome alone refuses to install from.
    expect(installabilityErrors.filter((error) => error.errorId !== 'in-incognito')).toEqual([]);
  } finally {
    await browser.close();
  }
});
