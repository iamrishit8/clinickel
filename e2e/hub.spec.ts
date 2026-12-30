import { expect, test } from './fixtures.ts';

test('the hub is ready with its database while the internet is down', async ({ page }) => {
  const response = await page.goto('/health/ready');

  expect(response?.status()).toBe(200);
  expect(await response?.json()).toMatchObject({
    status: 'ok',
    checks: [{ name: 'database', status: 'ok' }],
  });
});

test('answers carry security headers, without HSTS on the local network', async ({ page }) => {
  const response = await page.goto('/health/live');
  const headers = response?.headers() ?? {};

  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['cache-control']).toBe('no-store');
  expect(headers['content-security-policy']).toContain("default-src 'self'");
  expect(headers['strict-transport-security']).toBeUndefined();
});

test('an unknown address gives a plain error with a request id', async ({ page }) => {
  const response = await page.goto('/no-such-page');

  expect(response?.status()).toBe(404);
  expect(await response?.json()).toMatchObject({
    error: { code: 'not_found', requestId: response?.headers()['x-request-id'] },
  });
});

test('the test browser cannot reach the internet', async ({ page }) => {
  // Chromium and WebKit word the same refusal differently.
  await expect(page.goto('https://example.com/')).rejects.toThrow(
    /ERR_INTERNET_DISCONNECTED|Blocked by Web Inspector/,
  );
});
