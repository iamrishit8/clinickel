# Decisions

Newest last. Each entry: what, why, and what was rejected.

## D001 Clinic Hub for offline use (2026-12-31)

A server on a clinic computer runs the same code as the cloud. Browsers alone cannot share a live queue during an outage. Rejected: per-browser caching only; a desktop app per device.

## D002 Modular monolith in one repository (2026-12-31)

One codebase for cloud and hub. Rejected: microservices, which a reception PC cannot reasonably run.

## D003 One fresh session per work package (2026-12-31)

A session cannot reliably measure its context and replace itself, so packages are sized to fit and a runner starts each one. Rejected: one long session relying on automatic compaction.

## D004 Runner sessions use Sonnet, auto permission mode, no MCP servers (2026-12-31)

Sonnet matches the model chosen for implementation and uses less of the plan's limits; override with `AUTOPILOT_MODEL`. Auto mode keeps safety checks. MCP servers are disabled so unattended sessions cannot reach connected accounts. Rejected: bypassing all permissions.

## D005 TypeScript 6.0, not 7 (2026-12-31)

typescript-eslint supports versions below 6.1. Revisit when it supports 7.

## D006 The runner pushes, not the sessions (2026-12-31)

Pushing is deterministic code that first requires a clean tree and passing checks.
