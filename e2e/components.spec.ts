import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { WEB_URL } from './web.ts';

test.use({ baseURL: WEB_URL });

test.beforeEach(async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Components' })).toBeVisible();
  // Everything below happens with the network gone: a component may not need it once loaded.
  await context.setOffline(true);
});

/** What a toast shows. A problem is also announced by a second, visually hidden copy. */
const toasts = (page: Page) => page.getByRole('region', { name: 'Notifications' });

test('fields are named, described and marked invalid', async ({ page }) => {
  await expect(page.getByRole('textbox', { name: 'Phone number' })).toHaveAccessibleDescription(
    '10 digits',
  );
  const age = page.getByRole('textbox', { name: 'Age' });
  await expect(age).toHaveAttribute('aria-invalid', 'true');
  await expect(age).toHaveAccessibleDescription('Enter an age from 0 to 120.');

  const doctor = page.getByRole('combobox', { name: 'Doctor' });
  await expect(doctor).toHaveValue('');
  await doctor.selectOption('khan');
  await expect(doctor).toHaveValue('khan');
});

test('a pending button cannot be pressed twice and keeps focus', async ({ page }) => {
  await page.getByRole('button', { name: 'Save once' }).focus();
  await page.keyboard.press('Enter');
  const pending = page.getByRole('button', { name: 'Saving…' });
  await expect(pending).toBeFocused();
  await expect(pending).toHaveAttribute('aria-busy', 'true');
  await page.keyboard.press('Enter');
  await pending.click({ force: true });
  await expect(page.getByText('Saved 1 times')).toBeVisible();
});

test('a dialog keeps typed work, traps focus and hands it back', async ({ page }) => {
  const opener = page.getByRole('button', { name: 'New patient' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'New patient' });
  await expect(dialog).toBeVisible();

  await dialog.getByRole('button', { name: 'Add patient' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveAccessibleDescription(
    'Enter the patient’s name.',
  );

  await dialog.getByRole('textbox', { name: 'Name' }).fill('Asha Verma');
  await page.mouse.click(5, 5);
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue('Asha Verma');

  for (let press = 0; press < 6; press++) {
    await page.keyboard.press('Tab');
    await expect
      .poll(() => dialog.evaluate((node) => node.contains(document.activeElement)))
      .toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();

  await opener.click();
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Asha Verma');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(toasts(page).getByText('Asha Verma added')).toBeVisible();
});

test('a confirmation starts on the safe choice and offers undo', async ({ page }) => {
  const opener = page.getByRole('button', { name: 'Cancel appointment…' });
  await opener.click();
  const dialog = page.getByRole('alertdialog', { name: 'Cancel this appointment?' });
  await expect(dialog.getByRole('button', { name: 'Keep it' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(toasts(page).getByText('Appointment cancelled')).toBeHidden();

  await opener.click();
  await dialog.getByRole('button', { name: 'Cancel appointment' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(toasts(page).getByText('Appointment restored')).toBeVisible();
  await expect(toasts(page).getByText('Appointment cancelled')).toBeHidden();
});

test('a toast never covers the buttons of a dialog', async ({ page }) => {
  await page.getByRole('button', { name: 'Show a problem' }).click();
  await page.getByRole('button', { name: 'Cancel appointment…' }).click();
  // A click fails if anything else would receive it.
  await page.getByRole('button', { name: 'Cancel appointment', exact: true }).click();
  await expect(toasts(page).getByText('Appointment cancelled')).toBeVisible();
});

test('a menu works from the keyboard', async ({ page }) => {
  const opener = page.getByRole('button', { name: 'Token actions' });
  await opener.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Call in' })).toBeFocused();
  await expect(page.getByRole('menuitem', { name: 'Print token' })).toBeDisabled();
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: 'Mark no-show' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(opener).toBeFocused();
  await expect(toasts(page).getByText('Marked as no-show')).toBeVisible();
});

test('a problem stays on screen until it is closed', async ({ page }) => {
  await page.clock.install();
  await page.getByRole('button', { name: 'Token actions' }).click();
  await page.getByRole('menuitem', { name: 'Call in' }).click();
  await page.getByRole('button', { name: 'Show a problem' }).click();
  await page.mouse.move(0, 0);
  await expect(toasts(page).getByText('Called in')).toBeVisible();

  await page.clock.fastForward(60_000);
  await expect(toasts(page).getByText('Called in')).toBeHidden();
  // It was announced when it arrived; F6 is how a keyboard or screen-reader user goes to it.
  await expect(page.getByRole('alert')).toContainText('Not printed');
  await page.keyboard.press('F6');
  const problem = page.getByRole('alertdialog', { name: 'Not printed' });
  await expect(problem).toContainText('Problem');
  await problem.getByRole('button', { name: 'Close' }).click();
  await expect(problem).toBeHidden();
});

test('tabs move by arrow keys and keep what was typed', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Diagnosis' }).fill('Viral fever');
  await page.getByRole('tab', { name: 'Visit' }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('tabpanel', { name: 'History' })).toContainText('No earlier visits.');
  await page.getByRole('tab', { name: 'Visit' }).click();
  await expect(page.getByRole('textbox', { name: 'Diagnosis' })).toHaveValue('Viral fever');
});
