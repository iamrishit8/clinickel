# Architecture

The target design is PLAN.md section 2. This file records what exists and must be kept current.

## Exists now

| Path                 | Contents                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| `apps/server`        | API server for cloud and hub: config, logging, errors, health                                                |
| `packages/core`      | Module list and `AppError`; business rules arrive per phase                                                  |
| `packages/contracts` | Shared API types                                                                                             |
| `packages/db`        | Schema, migrations, tenant policies, embedded Postgres, seeds                                                |
| `scripts/autopilot`  | Build runner: `status` (progress file), `limits` (session outcome), `session` (spawns the CLI), `run` (loop) |

## Server

- `CLINICKEL_MODE` picks `cloud` or `hub`. Same code; today the only difference is that the cloud sends HSTS. The mode appears in health reports and the start log.
- Offline: the server needs no internet and no cloud keys to start or to report ready. Health checks cover local dependencies only.
- Failed requests return `ErrorResponse` (`contracts`). Throw `AppError` (`core`) for expected failures; anything else becomes a generic 500.
- Validate request input with `parseInput` (`validate.ts`).
- `GET /health/live`: the process is up. `GET /health/ready`: runs the registered `HealthCheck`s, 503 if one fails. The database is registered.
- Source runs directly on Node (type stripping), so relative imports end in `.ts`.

## Boundaries (enforced by lint)

- Packages are imported only through their public entry.
- `core` imports no framework, database, adapter or UI code.

## Data model and sync

Tables: `clinics`, `branches`, `staff_members`, `patients`, `seed_runs`. Later phases extend them. Sync is added in phase 3.

- All data access goes through `Database.withTenant(clinicId, work)`. There is no unscoped query handle.
- IDs are UUIDv7: `newId()` in `core` on devices, `uuidv7()` as the database default.
- A clinic-owned table starts with `tenantColumns()` and has a unique `(clinic_id, id)` if anything refers to it. Foreign keys between clinic-owned tables include `clinic_id`, because Postgres checks them without row-level security.

### Adding a table

1. Define it in `packages/db/src/schema` and export it from `schema/index.ts`.
2. `pnpm --filter @clinickel/db generate --name=<change>`.
3. `pnpm --filter @clinickel/db generate --custom --name=protect-<table>` and add `SELECT app.protect_tenant_table('public.<table>');`.

Tests fail if the schema has no migration or a table has no tenant policy. Never edit a released migration.

### Start-up

A hub without `CLINICKEL_DATABASE_URL` runs its own Postgres from `CLINICKEL_DATA_DIR`, creating and migrating it first, so it needs no internet or installed database. If a crash left that Postgres running, it is reused. Seeds (`runSeeds`) apply once each per clinic; `DEMO_SEEDS` is the demo clinic, and later phases append to it.
