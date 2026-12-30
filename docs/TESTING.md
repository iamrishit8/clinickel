# Testing

`pnpm check` runs formatting, lint, types and tests; CI runs the same.

- Unit tests sit beside the code as `*.test.ts` / `*.test.mjs` (Vitest).
- `scripts/autopilot/run.test.mjs` drives the runner against a fake CLI and a local remote.
- Database tests use `createTestDatabase()` from `@clinickel/db/testing` (PGlite, application role); a few start the real embedded Postgres.
- PGlite has one connection, so anything about concurrent writers needs the embedded Postgres (`jobs.test.ts`).
- Browser tests are added in 0.6; offline fault cases in 3.7.
