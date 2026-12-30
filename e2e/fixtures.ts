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
  page: async ({ page, browserName }, use) => {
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
