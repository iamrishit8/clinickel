# Architecture

The target design is PLAN.md section 2. This file records what exists and must be kept current.

## Exists now

| Path                 | Contents                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| `apps/server`        | API server for cloud and hub: config, logging, errors, health                                                |
| `packages/core`      | Module list and `AppError`; business rules arrive per phase                                                  |
| `packages/contracts` | Shared API types                                                                                             |
| `scripts/autopilot`  | Build runner: `status` (progress file), `limits` (session outcome), `session` (spawns the CLI), `run` (loop) |

## Server

- `CLINICKEL_MODE` picks `cloud` or `hub`. Same code; today the only difference is that the cloud sends HSTS. The mode appears in health reports and the start log.
- Offline: the server needs no internet and no cloud keys to start or to report ready. Health checks cover local dependencies only.
- Failed requests return `ErrorResponse` (`contracts`). Throw `AppError` (`core`) for expected failures; anything else becomes a generic 500.
- Validate request input with `parseInput` (`validate.ts`).
- `GET /health/live`: the process is up. `GET /health/ready`: runs the registered `HealthCheck`s, 503 if one fails. None are registered until the database arrives in 0.4.
- Source runs directly on Node (type stripping), so relative imports end in `.ts`.

## Boundaries (enforced by lint)

- Packages are imported only through their public entry.
- `core` imports no framework, database, adapter or UI code.

## Data model and sync

Added in phases 0.4 and 3.
