/** Automated WCAG 2.2 AA checks (axe) on the gallery and the app shell, in both themes. */
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

/** Scans what is on screen now in the light and then the dark theme. */
async function check(page: Page, what: string, skipRules: string[] = []) {
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    // Colours and dialogs may still be moving; contrast is judged on where they end up.
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
          .map((animation) => animation.finished.catch(() => undefined)),
      ),
    );
    const { violations } = await new AxeBuilder({ page })
      .withTags([...WCAG, 'best-practice'])
      // Base UI's invisible markers that keep focus inside an overlay: they pass focus straight
      // on, so nobody can land on them, but axe reads them as unnamed hidden buttons.
      .exclude('[data-base-ui-focus-guard]')
      .disableRules(skipRules)
      .analyze();
    const found = violations.map(
      ({ id, help, nodes }) =>
        `${id}: ${help} at ${nodes.map((n) => n.target.join(' ')).join(', ')}`,
    );
    expect.soft(found, `${what}, ${theme}`).toEqual([]);
  }
}

test.describe('gallery', () => {
  // Scanning the whole gallery twice over takes most of the usual limit on a slow machine.
  test.slow();

  test.beforeEach(async ({ page }) => {
    await page.goto('/#/gallery');
    await expect(page.getByRole('heading', { name: 'Components' })).toBeVisible();
  });

  for (const density of ['Comfortable', 'Compact']) {
    test(`the page, ${density.toLowerCase()}`, async ({ page }) => {
      await page.getByRole('radio', { name: density }).check();
      await check(page, 'page');
    });
  }

  test('dialogs, menu, palette and toasts', async ({ page }) => {
    await page.getByRole('button', { name: 'New patient' }).click();
    await page.getByRole('button', { name: 'Add patient' }).click();
    await expect(page.getByText('Enter the patient’s name.')).toBeVisible();
    await check(page, 'form dialog with an error');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Cancel appointment…' }).click();
    await check(page, 'confirmation');
    await page.getByRole('button', { name: 'Keep it' }).click();

    await page.getByRole('button', { name: 'Token actions' }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    // A menu floats beside the page, outside its landmarks, and needs none of its own.
    await check(page, 'menu', ['region']);
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Command palette' }).click();
    await check(page, 'command palette');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Show a problem' }).click();
    await page.getByRole('button', { name: 'Token actions' }).click();
    await page.getByRole('menuitem', { name: 'Call in' }).click();
    await expect(page.getByRole('menu')).toBeHidden();
    await check(page, 'toasts');
  });

  test('other tabs, data states, chart readings and chart tables', async ({ page }) => {
    await page.getByRole('tab', { name: 'History' }).click();
    for (const state of ['Loading', 'Empty', 'Failed', 'Saved copy']) {
      await page.getByRole('button', { name: state, exact: true }).click();
      await check(page, state);
    }
    await page.getByRole('img', { name: 'Blood pressure (mmHg)' }).focus();
    await page.keyboard.press('End');
    await check(page, 'chart reading');
    for (const button of await page.getByRole('button', { name: 'Show as table' }).all())
      await button.click();
    await check(page, 'chart tables');
  });
});

test.describe('app shell', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: /^Connected/ })).toBeVisible();
  });

  test('screens', async ({ page }) => {
    await check(page, 'today');
    for (const [address, title] of [
      ['/#/consultations', 'Not available for your role'],
      ['/#/nothing', 'Page not found'],
    ] as const) {
      await page.goto(address);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      await check(page, title);
    }
  });

  test('dialogs and the command palette', async ({ page }, info) => {
    await page.getByRole('button', { name: 'Display and role' }).click();
    await check(page, 'display and role');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: /^Connected/ }).click();
    await check(page, 'connection details');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Search actions' }).click();
    await check(page, 'command palette');
    await page.keyboard.press('Escape');

    if (/android|iphone/.test(info.project.name)) {
      await page.getByRole('button', { name: 'More' }).click();
      await check(page, 'more screens');
    }
  });

  test('a lost connection', async ({ page }) => {
    await page.route('**/health/ready', (route) => route.abort('connectionrefused'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByRole('status').filter({ hasText: 'Cannot reach' })).toBeVisible();
    await check(page, 'no connection');
  });
});

test.describe('in Hindi', () => {
  test.use({ locale: 'hi-IN' });

  test('the app shell and its dialogs', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: /^जुड़ा है/ })).toBeVisible();
    await check(page, 'today');
    for (const button of ['दिखावट और भूमिका', /^जुड़ा है/, 'काम खोजें']) {
      await page.getByRole('button', { name: button }).click();
      await check(page, String(button));
      await page.keyboard.press('Escape');
    }
  });

  test('the words the components say themselves', async ({ page }) => {
    await page.goto('/#/gallery');
    await page.getByRole('button', { name: 'New patient' }).click();
    await expect(page.getByRole('button', { name: 'बंद करें' })).toBeVisible();
    await check(page, 'dialog');
  });
});
