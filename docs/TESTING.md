# Testing

`pnpm check` runs formatting, lint, types and tests; CI runs the same.

- Unit tests sit beside the code as `*.test.ts` / `*.test.mjs` (Vitest).
- `scripts/autopilot/run.test.mjs` drives the runner against a fake CLI and a local remote.
- Database and browser tests are added in 0.4 and 0.6; offline fault cases in 3.7.
