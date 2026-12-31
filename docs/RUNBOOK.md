# Runbook

## Server

`pnpm dev` builds the staff app and runs the server as a hub on `127.0.0.1:3000`. The server serves the app only if `pnpm --filter @clinickel/web build` has run before it starts; otherwise it logs `web app not built`. `pnpm --filter @clinickel/server start` uses only the environment:

| Variable              | Values                           | Default   |
| --------------------- | -------------------------------- | --------- |
| `CLINICKEL_MODE`      | `cloud`, `hub`                   | required  |
| `CLINICKEL_HOST`      | address to listen on             | `0.0.0.0` |
| `CLINICKEL_PORT`      | 0-65535                          | `3000`    |
| `CLINICKEL_LOG_LEVEL` | `debug`, `info`, `warn`, `error` | `info`    |

| Database variable              | Meaning                                                      | Default |
| ------------------------------ | ------------------------------------------------------------ | ------- |
| `CLINICKEL_DATABASE_URL`       | Postgres URL for the `clinickel_app` role. Required in cloud | none    |
| `CLINICKEL_DATABASE_ADMIN_URL` | Owner URL; if set, migrations run at start                   | none    |
| `CLINICKEL_DATA_DIR`           | Where a hub without a URL keeps its own database             | `.data` |
| `CLINICKEL_DATABASE_PORT`      | Port of that database                                        | `54329` |
| `CLINICKEL_SEED_DEMO`          | `true` adds the demo clinic. Refused in cloud                | `false` |

Background jobs that failed every retry are in `pgboss.job` under `outbox-dead`; the server log has `background job failed`. Migrations (the admin URL) also install the job queue, so a server without it needs them run once.

With an external database, the owner must be able to create roles on the first migration, and `clinickel_app` then needs a login: `alter role clinickel_app login password '...'`.

A hub's data directory holds the database, its passwords and `postgres.log`; copy it only while the server is stopped. After a power cut, just start the server again. To reset a development database, stop the server and delete `apps/server/.data`.

Check it with `curl localhost:3000/health/ready`. Logs are JSON lines on standard output. Quote the `requestId` from an error to find its log line.

## Signing in

With `CLINICKEL_SEED_DEMO=true` the demo staff sign in with `5550000100` (owner and doctor) to `5550000107`. No message is sent: read the code from `curl localhost:3000/api/dev/messages`. With `pnpm dev:web`, start the hub beside it.

- Locked PIN: the person signs in with a code.
- Lost or stolen device: an owner opens their account (top right), unlocks owner actions, and chooses "Sign out device". This works on the hub with no internet.
- Lost authenticator: another owner resets it (`POST /api/identity/reset-second-factor`; a screen comes in 2.7). A clinic's only owner has no self-service recovery: delete their row in `second_factors` as the database owner.

## Unattended build

- Start: `scripts/autopilot.sh --background`. The Mac must stay powered, open and online.
- Watch: `tail -f .autopilot/runner.log`; session transcripts are in `.autopilot/logs/`.
- Stop: `scripts/autopilot.sh --stop`.
- Blocked package: read "Blockers" in STATUS.md and the log, fix the cause, reset its mark to `[ ]`, delete `.autopilot/state.json`, restart.
- "not signed in": run the CLI once and `/login`.
- "still fails after 3 repairs": fix `main` by hand, delete `.autopilot/state.json`, restart.
- After changing the runner's own code, stop it and start it again.

Deployment, restore and hub support are added in phases 3, 15 and 16.
