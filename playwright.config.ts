import { defineConfig, devices } from '@playwright/test';
import { WEB_PORT, WEB_URL } from './e2e/web.ts';

/** Kept apart from the development server's ports, so both can run at once. */
const PORT = 3100;
const DATABASE_PORT = 54339;
const DATA_DIR = '.data/e2e';
const baseURL = `http://127.0.0.1:${PORT}`;
const CI = Boolean(process.env.CI);

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: CI,
  reporter: CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  // Phone and desktop, light and dark, and both browser engines clinics will use.
  projects: [
    { name: 'desktop-light', use: { ...devices['Desktop Chrome'], colorScheme: 'light' } },
    { name: 'desktop-dark', use: { ...devices['Desktop Chrome'], colorScheme: 'dark' } },
    { name: 'android-light', use: { ...devices['Pixel 7'], colorScheme: 'light' } },
    { name: 'iphone-dark', use: { ...devices['iPhone 15'], colorScheme: 'dark' } },
  ],
  // A real hub with an empty database of its own, seeded with the demo clinic.
  webServer: [
    {
      command: `node -e "fs.rmSync('${DATA_DIR}', { recursive: true, force: true })" && exec node src/main.ts`,
      cwd: 'apps/server',
      url: `${baseURL}/health/ready`,
      reuseExistingServer: false,
      timeout: 120_000,
      // Without this the server is killed outright and its database keeps running.
      gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
      env: {
        CLINICKEL_MODE: 'hub',
        CLINICKEL_HOST: '127.0.0.1',
        CLINICKEL_PORT: String(PORT),
        CLINICKEL_DATABASE_PORT: String(DATABASE_PORT),
        CLINICKEL_DATA_DIR: DATA_DIR,
        CLINICKEL_SEED_DEMO: 'true',
      },
    },
    {
      command: `node node_modules/vite/bin/vite.js build && exec node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port ${WEB_PORT} --strictPort`,
      cwd: 'apps/web',
      url: WEB_URL,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
