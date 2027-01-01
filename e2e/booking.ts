/**
 * Booking for a caller against the real hub: find them, book, move, see it in the day, cancel, and
 * the hub out of reach. Run from the patients test, on the doctor already signed in.
 */
import type { Page, TestInfo } from '@playwright/test';
import { expect } from './fixtures.ts';

type Look = (page: Page, info: TestInfo, name: string) => Promise<void>;

/** Two to three days on, never a Sunday, when the demo doctors do not sit. */
function bookingDay() {
  const day = new Date(Date.now() + 2 * 86_400_000);
  const text = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(day);
  if (new Date(`${text()}T00:00:00Z`).getUTCDay() === 0) day.setTime(day.getTime() + 86_400_000);
  return text();
}

export async function bookingForACaller(
  page: Page,
  info: TestInfo,
  look: Look,
  { phone, name, doctor }: { phone: string; name: string; doctor: string },
) {
  const date = bookingDay();
  await page.goto('/#/appointments');
  await page.getByRole('tab', { name: 'Book', exact: true }).click();
  await page.getByLabel('Caller’s phone number or name').fill(phone);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page
    .getByRole('button', { name: `Choose ${name}` })
    .first()
    .click();

  const form = page.getByRole('form', { name: 'New appointment' });
  await form.getByLabel('Doctor').selectOption({ label: doctor });
  await form.getByLabel('Date').fill(date);
  const times = form.getByRole('group', { name: 'Free times' }).getByRole('button');
  await times.first().click();
  const first = await times.first().innerText();
  await look(page, info, 'booking');
  await form.getByRole('button', { name: 'Book appointment' }).click();
  await expect(page.getByRole('status').filter({ hasText: `Booked: ${name}` })).toBeVisible();
  const upcoming = page.getByRole('list', { name: 'Already booked' });
  await expect(upcoming.getByRole('listitem')).toContainText(first);
  await expect(times.filter({ hasText: first })).toHaveCount(0);
  await look(page, info, 'booked');

  await upcoming.getByRole('button', { name: 'Move' }).click();
  const moving = page.getByRole('dialog', { name: `Move ${name}’s appointment` });
  const free = moving.getByRole('group', { name: 'Free times' }).getByRole('button');
  const later = await free.nth(3).innerText();
  await free.nth(3).click();
  await look(page, info, 'move');
  await moving.getByRole('button', { name: 'Move' }).click();
  await expect(moving).toBeHidden();
  await expect(upcoming.getByRole('listitem')).toContainText(later);

  await page.getByRole('tab', { name: 'Day', exact: true }).click();
  await page.getByRole('tabpanel', { name: 'Day' }).getByLabel('Date').fill(date);
  const booked = page.getByRole('list', { name: `Booked with ${doctor}` });
  await expect(booked.getByRole('listitem', { name: `${later} ${name}` })).toBeVisible();
  await look(page, info, 'day');

  await booked.getByRole('button', { name: 'Cancel appointment' }).click();
  const cancelling = page.getByRole('dialog', { name: `Cancel ${name}’s appointment` });
  await look(page, info, 'cancel');
  await page.route('**/api/appointments/cancel', (route) => route.abort());
  await cancelling.getByRole('button', { name: 'Cancel appointment' }).click();
  await expect(cancelling.getByRole('alert')).toContainText('Nothing has been saved.');
  await page.unroute('**/api/appointments/cancel');
  await cancelling.getByRole('button', { name: 'Cancel appointment' }).click();
  await expect(cancelling).toBeHidden();
  await expect(booked).toHaveCount(0);

  await page.getByRole('tab', { name: 'To move' }).click();
  await expect(page.getByText('Every booked appointment still has its place.')).toBeVisible();
}
