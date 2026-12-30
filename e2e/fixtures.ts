/** Browser tests import `test` and `expect` from here, never from Playwright directly. */
import { expect, test as base } from '@playwright/test';

export const test = base.extend({
  // The clinic has no internet: only the hub answers. A page that needs anything else is broken.
  context: async ({ context, baseURL }, use) => {
    const hub = new URL(baseURL ?? '').origin;
    await context.route(
      (url) => url.origin !== hub,
      (route) => route.abort('internetdisconnected'),
    );
    await use(context);
  },
  page: async ({ page }, use) => {
    const errors: Error[] = [];
    page.on('pageerror', (error) => errors.push(error));
    await use(page);
    expect(errors, 'uncaught errors in the page').toEqual([]);
  },
});

export { expect };
