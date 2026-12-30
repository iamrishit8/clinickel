import { configDefaults, defineConfig } from 'vitest/config';

const DATABASE_TESTS = '{apps,packages}/**/*.db.test.ts';
/** Starting Postgres takes far longer on a slow CI machine than Vitest allows by default. */
const DATABASE_TIMEOUT_MS = 30_000;

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['{apps,packages,scripts}/**/*.test.{ts,mjs}'],
          exclude: [...configDefaults.exclude, DATABASE_TESTS],
        },
      },
      {
        test: {
          name: 'database',
          include: [DATABASE_TESTS],
          testTimeout: DATABASE_TIMEOUT_MS,
          hookTimeout: DATABASE_TIMEOUT_MS,
        },
      },
    ],
  },
});
