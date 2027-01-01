/** What a role is shown. What it may do is tested against the hub (`access.db.test.ts`). */
import AxeBuilder from '@axe-core/playwright';
import { expect, OWNER, test } from './fixtures.ts';

test.use({ stubSignIn: false });

test('owner screens stay locked until the authenticator code', async ({ page }, info) => {
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({
      json: {
        identity: { ...OWNER, roles: ['owner', 'receptionist'], secondFactor: 'enter' },
        people: [],
      },
    }),
  );
  // Another of their roles gives this one.
  await page.goto('/#/messages');
  await expect(page.getByText('Messages is not built yet')).toBeVisible();

  await page.goto('/#/reports');
  await expect(page.getByText('This screen is locked')).toBeVisible();
  await expect(page.getByText('Reports is not built yet')).toBeHidden();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { violations } = await new AxeBuilder({ page })
    .exclude('[data-base-ui-focus-guard]')
    .analyze();
  expect(
    violations.map((v) => `${v.id} at ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
  await page.screenshot({ path: info.outputPath('locked.png') });

  await page.getByRole('main').getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
});
