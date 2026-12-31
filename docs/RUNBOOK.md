# Runbook

## Server

`pnpm dev` builds the staff app and runs the server as a hub on `127.0.0.1:3000`. The server serves the app only if `pnpm --filter @clinickel/web build` has run before it starts; otherwise it logs `web app not built`. `pnpm --filter @clinickel/server start` uses only the environment:

| Variable               | Values                           | Default   |
| ---------------------- | -------------------------------- | --------- |
| `CLINICKEL_MODE`       | `cloud`, `hub`                   | required  |
| `CLINICKEL_HOST`       | address to listen on             | `0.0.0.0` |
| `CLINICKEL_PORT`       | 0-65535 (HTTP)                   | `3000`    |
| `CLINICKEL_HTTPS_PORT` | 0-65535, hub only                | `3443`    |
| `CLINICKEL_LOG_LEVEL`  | `debug`, `info`, `warn`, `error` | `info`    |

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

## Syncing a hub with the cloud

There is no screen for this yet (3.6). The hub needs `CLINICKEL_CLOUD_URL` (the cloud's HTTPS address) and `CLINICKEL_SYNC_KEY`, never committed to a file in the repository. The key is `<clinic ID>.<43 random characters>` (`newHubKey` in `apps/server/src/sync/key.ts`); the owner registers its SHA-256 with `POST /api/hubs/add` (`name`, `keyHash`). Demo data must be off.

- The log says `synced with the cloud`, or `sync with the cloud failed` with a code: `unauthenticated` (key wrong or revoked), `conflict` (hub and cloud on different versions: update the older), anything else is usually no internet. It retries by itself.
- The activity log is copied both ways with the records. A database restored from a backup, or copied to a second machine, must get a new server ID before use, as its owner: `CREATE OR REPLACE FUNCTION app.server_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT '<new UUID>'::uuid $$;`. Otherwise the tamper check reports its new entries.
- `changes held back from sync` means some records could not be applied and the two do not match. They are in `sync_held`, with the Postgres error code. Usually one mobile number was added as staff on both sides (`23505`): change the number on one of the two records (Staff screen), and both arrive at the next round. Then switch off the one not wanted.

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

## Setting up clinic devices

A hub listens on two ports: HTTP (`CLINICKEL_PORT`, 3000) and HTTPS (`CLINICKEL_HTTPS_PORT`, 3443). `pnpm dev` listens on this computer only; to try another device, start with `CLINICKEL_HOST=0.0.0.0`, and allow both ports if the computer's firewall asks.

1. Give the hub computer a fixed address in the router (a DHCP reservation). It copes with a new one, but devices that saved the old address would not find it.
2. On the hub computer, open `http://localhost:3000/#/connect`. It shows the certificate fingerprint and the secure addresses.
3. On each device, on the clinic Wi-Fi, open `http://<hub address>:3000`. Follow the steps shown, comparing the fingerprint before installing.
4. Open a secure address, check that "Keeps the app for offline use" says Passed, test the camera, and install the app.

Prefer the `.local` name: it survives an address change. Android before version 12 may not find it; use the number there.

The certificates are in `<data directory>/tls`. `authority.key` can vouch for this hub to every device that trusts it: never copy it off the computer except into an encrypted backup. If it is lost, the server refuses to start; restore it, or delete the whole `tls` folder, remove the old certificate from every device and set each up again.

Deployment, restore and hub support are added in phases 3, 15 and 16.
