# Runbook

## Server

`pnpm dev` runs it as a hub on `127.0.0.1:3000`. `pnpm --filter @clinickel/server start` uses only the environment:

| Variable              | Values                           | Default   |
| --------------------- | -------------------------------- | --------- |
| `CLINICKEL_MODE`      | `cloud`, `hub`                   | required  |
| `CLINICKEL_HOST`      | address to listen on             | `0.0.0.0` |
| `CLINICKEL_PORT`      | 0-65535                          | `3000`    |
| `CLINICKEL_LOG_LEVEL` | `debug`, `info`, `warn`, `error` | `info`    |

Check it with `curl localhost:3000/health/ready`. Logs are JSON lines on standard output. Quote the `requestId` from an error to find its log line.

## Unattended build

- Start: `scripts/autopilot.sh --background`. The Mac must stay powered, open and online.
- Watch: `tail -f .autopilot/runner.log`; session transcripts are in `.autopilot/logs/`.
- Stop: `scripts/autopilot.sh --stop`.
- Blocked package: read "Blockers" in STATUS.md and the log, fix the cause, reset its mark to `[ ]`, delete `.autopilot/state.json`, restart.
- "not signed in": run the CLI once and `/login`.

Deployment, restore and hub support are added in phases 3, 15 and 16.
