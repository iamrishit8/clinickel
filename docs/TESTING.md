# Testing

| Command          | Runs                                                    |
| ---------------- | ------------------------------------------------------- |
| `pnpm check`     | formatting, lint, types, unit and database tests        |
| `pnpm test:unit` | `*.test.ts` / `*.test.mjs` beside the code; no database |
| `pnpm test:db`   | `*.db.test.ts`: anything that starts Postgres           |
| `pnpm test:e2e`  | browser tests in `e2e/` (Playwright)                    |

Run `pnpm test:e2e:install` once, and again after upgrading Playwright. CI runs `check` and the browser tests as two jobs; the runner runs both before pushing a phase. At a phase review, also run them from a clean clone on Linux (D020).

## Unit and database

- `createTestDatabase()` from `@clinickel/db/testing` gives PGlite as the application role; `freePort()` is there too. A few tests start the real embedded Postgres.
- PGlite has one connection, so anything about concurrent writers needs the embedded Postgres (`jobs.db.test.ts`).
- `scripts/autopilot/run.test.mjs` drives the runner against a fake CLI and a local remote.

## Browser

- Playwright starts its own hub on port 3100 with an empty database and the demo clinic (`apps/server/.data/e2e`), so tests can run beside `pnpm dev`. Tests share that database: create what you change.
- It also builds `apps/web` and serves it on port 3101 (`e2e/web.ts`); specs for the app set `test.use({ baseURL: WEB_URL })`.
- Projects: desktop light, desktop dark, Android light, iPhone dark (WebKit).
- Import `test` and `expect` from `e2e/fixtures.ts`. It cuts off the internet (only the hub answers) and fails a test on any uncaught page error.
- Accessibility (axe) and visual checks arrive with the first screens (1.5); offline fault cases in 3.7.
