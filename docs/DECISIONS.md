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

## D007 Run TypeScript directly on Node (2026-12-31)

Node 24 strips types itself, so there is no build step in development or for the server. Imports carry `.ts` extensions and only erasable syntax is allowed. Rejected: `tsx` (an extra dependency); compiling to `dist`. Revisit when the hub is packaged (3.5).

## D008 Own logger that redacts by allowlist (2026-12-31)

A log field is hidden unless its name is listed in `redact.ts`; error messages are never logged. Names and clinical text cannot be detected by pattern, so a list of fields to hide would miss some. Rejected: pino with path redaction.

## D009 Mode is always explicit (2026-12-31)

The server refuses to start without `CLINICKEL_MODE`, so a hub cannot silently run as a cloud or the reverse. Rejected: defaulting to one of them.
