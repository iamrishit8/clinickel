/**
 * The activity log screen: what it shows, and what it does with the hub out of reach. Reading the
 * real log is part of the owner's sign-in in `auth.spec.ts`.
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

const entry = {
  id: '019b76da-a800-7000-8000-0000000000e1',
  seq: 1,
  occurredAt: '2026-12-31T05:00:00.000Z',
  actorKind: 'staff',
  actorName: 'Dr. Meera Kulkarni',
  action: 'branch.update',
  entityType: 'branch',
  entityId: '019b76da-a800-7000-8000-0000000000b1',
  entityName: 'Kothrud',
  before: { name: 'Kothrud', city: 'Pune' },
  after: { name: 'Kothrud Road', city: 'Pune' },
  hidden: false,
};
const answer = { entries: [entry], next: null, people: [], names: {} };

test('shows before and after, and keeps them when the hub is lost', async ({ page }, info) => {
  let reachable = true;
  await page.route('**/api/audit/entries*', (route) =>
    reachable ? route.fulfill({ json: answer }) : route.abort(),
  );
  await page.goto('/#/activity');
  const list = page.getByRole('list', { name: 'Entries, newest first' });
  await expect(list.getByText('Changed a branch')).toBeVisible();
  await expect(page.getByText('Tampering: not checked.')).toBeVisible();
  await list.locator('summary').click();
  // Only what differs.
  await expect(list.getByRole('cell', { name: 'Kothrud Road' })).toBeVisible();
  await expect(list.getByRole('rowheader', { name: 'City' })).toBeHidden();
  await look(page, info, 'entries');

  reachable = false;
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByText('Could not refresh.')).toBeVisible();
  await expect(list.getByText('Changed a branch')).toBeVisible();

  // Other filters cannot be answered, so the old entries do not stand under them.
  await page.getByLabel('What happened').selectOption('views');
  await expect(page.getByRole('alert')).toContainText('The activity log could not be loaded.');
  await expect(list).toBeHidden();
});
