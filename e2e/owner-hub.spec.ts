/**
 * The owner's "Hub and devices" screen, with the hub's answers given here: what is wrong, the code
 * a new device scans, and in the cloud the computers that may sync. The hub's own answers are
 * tested on a real database in `apps/server`.
 */
import { createHash } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';
import { expect, OWNER, test } from './fixtures.ts';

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

const fingerprint = Array.from({ length: 32 }, () => 'A1').join(':');

const healthy = {
  server: 'hub',
  checkedAt: '2026-05-10T12:00:00.000Z',
  version: '1.4.0',
  held: { count: 0, changes: [] },
  machine: {
    pairing: {
      addresses: ['http://192.168.1.20:3000/#/connect', 'http://reception.local:3000/#/connect'],
      fingerprint,
    },
    backup: {
      on: true,
      secondPlace: true,
      last: { at: '2026-05-10T02:00:00.000Z', copied: true },
    },
    update: { staged: null, failed: null },
    freeBytes: 80 * 1024 ** 3,
    sync: { on: true, lastSyncedAt: '2026-05-10T11:59:50.000Z', unsent: 0, clockAheadMs: 800 },
  },
};

const unwell = {
  ...healthy,
  held: {
    count: 1,
    changes: [
      {
        table: 'memberships',
        errorCode: '23505',
        heldAt: '2026-05-09T09:00:00.000Z',
        name: 'Sunil Pawar',
      },
    ],
  },
  machine: {
    ...healthy.machine,
    backup: {
      on: true,
      secondPlace: true,
      last: { at: '2026-05-01T02:00:00.000Z', copied: false },
    },
    sync: {
      on: true,
      lastSyncedAt: '2026-05-09T09:00:00.000Z',
      unsent: 12,
      clockAheadMs: 26 * 3_600_000,
    },
  },
};

const devices = [
  { id: OWNER.deviceId, name: 'Chrome · Windows', lastSeenAt: '2026-05-10T11:00:00.000Z' },
];

test.beforeEach(async ({ page }) => {
  await page.route('**/api/identity/devices', (route) => route.fulfill({ json: devices }));
});

test('shows a healthy hub, the code for a new device and the devices', async ({ page }, info) => {
  await page.route('**/api/hubs/health', (route) => route.fulfill({ json: healthy }));
  await page.goto('/#/hub');

  await expect(page.getByText('No problems found', { exact: false })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Free disk space' })).toContainText('80 GB');
  await expect(page.getByRole('img', { name: /QR code/ })).toBeVisible();
  await expect(page.getByText('http://192.168.1.20:3000/#/connect')).toBeVisible();
  await page.getByLabel('Address in the code').selectOption({ label: 'reception.local:3000' });
  await expect(page.getByText('http://reception.local:3000/#/connect')).toBeVisible();
  await expect(page.getByText('Chrome · Windows')).toBeVisible();
  await look(page, info, 'hub-well');
});

test('claims no check that did not run', async ({ page }) => {
  await page.route('**/api/hubs/health', (route) =>
    route.fulfill({
      json: { ...healthy, machine: { ...healthy.machine, update: null, freeBytes: null } },
    }),
  );
  await page.goto('/#/hub');

  await expect(page.getByText('Updates: not checked', { exact: false })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Free disk space' })).toContainText('Not checked');
});

test('says what is wrong, and keeps it on screen with the hub out of reach', async ({
  page,
}, info) => {
  let reachable = true;
  await page.route('**/api/hubs/health', (route) =>
    reachable ? route.fulfill({ json: unwell }) : route.abort('connectionrefused'),
  );
  await page.goto('/#/hub');

  await expect(page.getByText('more than two days old', { exact: false })).toBeVisible();
  await expect(page.getByText('did not reach the second place', { exact: false })).toBeVisible();
  await expect(page.getByText('has not synced for over an hour', { exact: false })).toBeVisible();
  await expect(page.getByText('clock does not match', { exact: false })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Changes held back' })).toContainText(
    'Person on the staff: Sunil Pawar',
  );
  await look(page, info, 'hub-unwell');

  reachable = false;
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(page.getByText('This is what it said last.', { exact: false })).toBeVisible();
  await expect(page.getByRole('img', { name: /QR code/ })).toBeVisible();
});

test('in the cloud, lets a clinic computer in and shows its key once', async ({ page }, info) => {
  const hubs: object[] = [];
  let sent: { name: string; keyHash: string } | undefined;
  await page.route('**/api/hubs/health', (route) =>
    route.fulfill({ json: { ...healthy, server: 'cloud', machine: null } }),
  );
  await page.route('**/api/hubs/list', (route) => route.fulfill({ json: { hubs } }));
  await page.route('**/api/hubs/add', async (route) => {
    sent = route.request().postDataJSON() as typeof sent;
    hubs.push({
      id: '019b76da-a800-7000-8000-0000000000f1',
      name: sent?.name,
      createdAt: '2026-05-10T12:00:00.000Z',
      lastSeenAt: null,
    });
    await route.fulfill({ json: { result: { hubId: '019b76da-a800-7000-8000-0000000000f1' } } });
  });
  await page.goto('/#/hub');

  await expect(page.getByText('No clinic computer may sync')).toBeVisible();
  await expect(page.getByRole('img', { name: /QR code/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Make a key' }).click();
  await expect(page.getByText('Give the computer a name.')).toBeVisible();
  await page.getByLabel('Name of the computer').fill('Reception PC');
  await page.getByRole('button', { name: 'Make a key' }).click();

  const settings = page.locator('pre');
  await expect(settings).toContainText(`CLINICKEL_SYNC_KEY=${OWNER.clinicId}.`);
  // Only the secret's hash left the browser.
  const secret = /\.([\w-]{43})/.exec((await settings.textContent()) ?? '')?.[1] ?? '';
  expect(sent).toEqual({
    name: 'Reception PC',
    keyHash: createHash('sha256').update(secret).digest('hex'),
  });
  await expect(page.getByRole('list', { name: 'Clinic computers that sync' })).toContainText(
    'Has not synced yet',
  );
  await look(page, info, 'hub-cloud');

  await page.getByRole('button', { name: 'I have saved the key' }).click();
  await expect(settings).toHaveCount(0);
});
