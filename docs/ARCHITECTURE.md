# Architecture

The target design is PLAN.md section 2. This file records what exists and must be kept current.

## Exists now

| Path                 | Contents                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| `packages/core`      | Module list; business rules arrive per phase                                                                 |
| `packages/contracts` | Shared API types                                                                                             |
| `scripts/autopilot`  | Build runner: `status` (progress file), `limits` (session outcome), `session` (spawns the CLI), `run` (loop) |

## Boundaries (enforced by lint)

- Packages are imported only through their public entry.
- `core` imports no framework, database, adapter or UI code.

## Data model and sync

Added in phases 0.4 and 3.
