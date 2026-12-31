/** Browser tests import `test` and `expect` from here, never from Playwright directly. */
import { expect, test as base, type Page } from '@playwright/test';

export const OWNER = {
  clinicId: '019b76da-a800-7000-8000-00000000d300',
  clinicName: 'Sahyadri Family Clinic (Demo)',
  staffId: '019b76da-a800-7000-8000-000000000001',
  fullName: 'Dr. Meera Kulkarni',
  roles: ['owner'],
  secondFactor: 'done',
  method: 'otp',
  deviceId: '019b76da-a800-7000-8000-0000000000de',
};

/** Makes the hub say this person is signed in. Sign-in itself is tested in `auth.spec.ts`. */
export async function signInAs(page: Page, roles: string[]) {
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ json: { identity: { ...OWNER, roles }, people: [] } }),
  );
}

export const test = base.extend<{ stubSignIn: boolean }>({
  stubSignIn: [true, { option: true }],
  // The clinic has no internet: only the hub answers. A page that needs anything else is broken.
  context: async ({ context, baseURL }, use) => {
    const hub = new URL(baseURL ?? '').origin;
    await context.route(
      (url) => url.origin !== hub,
      (route) => route.abort('internetdisconnected'),
    );
    await use(context);
  },
  page: async ({ page, browserName, stubSignIn }, use) => {
    if (stubSignIn) await signInAs(page, ['owner']);
    const errors: Error[] = [];
    page.on('pageerror', (error) => errors.push(error));
    // Something the security policy refused is missing from the screen, even if nothing threw.
    // Chromium only: WebKit also reports the styles that it and Playwright add themselves.
    page.on('console', (message) => {
      if (browserName === 'chromium' && message.text().includes('Content Security Policy'))
        errors.push(new Error(message.text()));
    });
    await use(page);
    expect(errors, 'uncaught errors in the page').toEqual([]);
  },
});

export { expect };
