/**
 * Patients against the real hub: register, a family on one number, a second record of one person,
 * merging and separating, and the hub out of reach. Run on one desktop and one phone, because the
 * demo clinic has two doctors to sign in as; each uses a family and numbers of its own.
 */
import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';
import { bookingForACaller } from './booking.ts';
import { certificates } from './certificates.ts';
import { consentForAChild } from './consent.ts';
import { medicineCatalogue } from './medicines.ts';
import { expect, test } from './fixtures.ts';
import { visitNotes } from './notes.ts';
import { dictation } from './dictation.ts';
import { handwriting } from './ink.ts';
import { paper } from './paper.ts';
import { vitals } from './vitals.ts';
import { prescriptionWriter } from './prescriptions.ts';
import { quickPrescribing } from './quick-prescribing.ts';
import { safetyCheck } from './safety.ts';
import { repeatPatient } from './repeat-patient.ts';
import { signing } from './signing.ts';
import { patientSummary } from './summary.ts';
import { throughAnOutage } from './offline.ts';
import { walkIn } from './walk-in.ts';

test.use({ stubSignIn: false });

const PROJECTS: Partial<
  Record<
    string,
    Record<
      'doctor' | 'doctorName' | 'family' | 'phone' | 'child' | 'childPhone' | 'away' | 'awayPhone',
      string
    >
  >
> = {
  'desktop-light': {
    doctor: '5550000101',
    doctorName: 'Dr. Arjun Deshpande',
    family: 'Gokhale',
    phone: '55500 07001',
    child: 'Ira Kelkar',
    childPhone: '55500 07101',
    away: 'Ranade',
    awayPhone: '55500 07201',
  },
  'iphone-dark': {
    doctor: '5550000102',
    doctorName: 'Dr. Farida Shaikh',
    family: 'Sathe',
    phone: '55500 07002',
    child: 'Neel Barve',
    childPhone: '55500 07102',
    away: 'Limaye',
    awayPhone: '55500 07202',
  },
};

/** The dialogs of this screen: a passing notice is a dialog too. */
const FORMS = /^(Register patient|Add family member|Merge two records|Separate these records\?)$/;

/** Accessibility and no sideways scroll, in both themes, with a picture of each. */
async function look(page: Page, info: TestInfo, name: string) {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.evaluate(() =>
      Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
    );
    // Scrolled part-way, a button can sit half under the top bar and be measured as too small.
    await page.evaluate(() => window.scrollTo(0, 0));
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .exclude('[data-base-ui-focus-guard]')
      .analyze();
    expect(violations.map(({ id, help }) => `${id}: ${help}`)).toEqual([]);
    const wider = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(wider, `${name} scrolls sideways`).toBe(false);
    await page.screenshot({ path: info.outputPath(`${name}-${colorScheme}.png`) });
  }
}

async function signIn(page: Page, phone: string) {
  await page.goto('/#/patients');
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.getByLabel('6-digit code')).toBeVisible();
  const response = await page.request.get('/api/dev/messages');
  const messages = (await response.json()) as { to: string; text: string }[];
  const code = messages.findLast((message) => message.to === `+91${phone}`)?.text.slice(0, 6);
  await page.getByLabel('6-digit code').fill(code ?? '');
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function fillForm(page: Page, name: string, sex: string, age: string) {
  const form = page.getByRole('dialog', { name: FORMS });
  await form.getByLabel(/^Full name/).fill(name);
  await form.getByLabel(/^Sex/).selectOption(sex);
  await form.getByLabel('Age in years').fill(age);
}

test('a family on one number, a second record, merged and separated', async ({ page }, info) => {
  const project = PROJECTS[info.project.name];
  test.skip(!project, 'one desktop and one phone');
  if (!project) return;
  // Every journey on one sign-in, with many accessibility scans: each new screen makes it longer,
  // and the iPhone project on GitHub already takes over three and a half minutes.
  test.setTimeout(420_000);
  const { doctor, family, phone } = project;
  const [mother, son] = [`Vidya ${family}`, `Tanmay ${family}`];
  const dialog = page.getByRole('dialog', { name: FORMS });
  const heading = (name: string) => page.getByRole('heading', { level: 2, name });
  await signIn(page, doctor);

  // Register, from a search that found nothing.
  await page.getByLabel('Mobile number or name').fill(phone);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByText('No patient found')).toBeVisible();
  await page.getByRole('button', { name: 'Register patient' }).click();
  await expect(dialog.getByLabel(/^Mobile number/)).toHaveValue(phone);
  await dialog.getByRole('button', { name: 'Register patient' }).click();
  await expect(dialog.getByText('Enter the patient’s name.')).toBeVisible();
  await fillForm(page, mother, 'female', '41');
  await look(page, info, 'register');

  await dialog.getByRole('button', { name: 'Register patient' }).click();
  await expect(heading(mother)).toBeVisible();
  await expect(page.getByText('About 41 years')).toBeVisible();

  // A second member of the family.
  await page.getByRole('button', { name: 'Add family member' }).click();
  // The list comes from the hub, which has taken over five seconds on a busy runner.
  await expect(dialog.getByRole('link', { name: mother })).toBeVisible({ timeout: 20_000 });
  await fillForm(page, son, 'male', '9');
  await dialog.getByRole('button', { name: 'Register patient' }).click();
  await expect(heading(son)).toBeVisible();
  const familyList = page.getByRole('list', { name: 'Family on this number' });
  await expect(familyList.getByRole('link', { name: mother })).toBeVisible();

  // The same person again is asked about, then registered anyway.
  // The list of who is on the number moves the button, so it cannot be pressed before it is there.
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/api/patients/search', async (route) => {
    await held;
    await route.continue();
  });
  await page.getByRole('button', { name: 'Add family member' }).click();
  await fillForm(page, mother, 'female', '41');
  const register = dialog.getByRole('button', { name: 'Register patient' });
  await expect(register).toBeDisabled();
  answer();
  await expect(register).toBeEnabled();
  await expect(dialog.getByRole('link', { name: mother })).toBeVisible();
  await page.unroute('**/api/patients/search');
  await register.click();
  await expect(dialog.getByText('This patient may already be registered')).toBeVisible();
  await look(page, info, 'may-exist');
  await dialog.getByRole('button', { name: 'This is a different person: register' }).click();
  await expect(dialog).toBeHidden();

  const duplicates = page.getByRole('list', { name: 'Possible duplicate records' });
  await expect(duplicates.getByText('Very likely the same person')).toBeVisible();
  await look(page, info, 'patient');
  await page.getByRole('button', { name: `Compare with ${mother}` }).click();
  await look(page, info, 'merge');
  await dialog.getByRole('button', { name: 'These are one person: merge' }).click();
  const merged = page.getByRole('list', { name: 'Records merged into this one' });
  await expect(merged).toBeVisible();
  await expect(duplicates).toBeHidden();
  await look(page, info, 'merged');

  await page.getByRole('button', { name: `Separate ${mother}` }).click();
  await page.getByRole('button', { name: 'Separate records' }).click();
  await expect(duplicates).toBeVisible();

  // Only what was changed is saved, so the form sends the record as it opened.
  await page.getByRole('button', { name: 'Edit details' }).click();
  const form = page.getByRole('dialog', { name: 'Edit details' });
  await form.getByLabel('Language for messages').selectOption('hi');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Changes saved.')).toBeVisible();
  await expect(form).toBeHidden();

  // Back to the search, which still holds the number. A record once loaded stays with the hub gone.
  await page.getByRole('link', { name: 'Back to search' }).click();
  const results = page.getByRole('list', { name: 'Patients found' });
  await expect(results.getByRole('link')).toHaveCount(3);
  await look(page, info, 'results');
  await page.route('**/api/patients/**', (route) => route.abort());
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByText('Could not refresh. This was loaded earlier.')).toBeVisible();
  await expect(results.getByRole('link')).toHaveCount(3);

  await page.unroute('**/api/patients/**');
  await bookingForACaller(page, info, look, { phone, name: son, doctor: project.doctorName });
  await walkIn(page, info, look, { phone, name: son, doctor: project.doctorName });
  await page.goto('/#/patients');
  const { child, childPhone } = project;
  await consentForAChild(page, info, look, { child, phone: childPhone });
  await patientSummary(page, info);
  await visitNotes(page, info);
  await dictation(page, info);
  await handwriting(page, info);
  await vitals(page, info);
  await prescriptionWriter(page, info);
  await quickPrescribing(page, info);
  await safetyCheck(page, info);
  await signing(page, info);
  await certificates(page, info);
  // After the prescription tests, as it adds to today's note and prescription.
  await paper(page, info);
  await repeatPatient(page, info);
  await medicineCatalogue(page, info);
  await page.goto('/#/patients');
  const { away, awayPhone } = project;
  await page.keyboard.press('Escape');
  await throughAnOutage(page, info, look, { family: away, phone: awayPhone });
});
