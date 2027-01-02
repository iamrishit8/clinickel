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
| `CLINICKEL_SEED_DEMO_ACTIVITY` | Demo clinic's invented visits, today's queue and bookings    | `true`  |
| `CLINICKEL_CLAUDE_API_KEY`     | Secret. Reads paper and dictated medicines; else demo only   | none    |
| `CLINICKEL_SARVAM_API_KEY`     | Secret. Writes out dictation; unset, only the demo clinic's  | none    |

| Hub variable                | Meaning                                               | Default |
| --------------------------- | ----------------------------------------------------- | ------- |
| `CLINICKEL_BACKUP_KEY`      | Recovery code; without it no backups are made         | none    |
| `CLINICKEL_BACKUP_COPY_DIR` | A second folder for each backup, which must exist     | none    |
| `CLINICKEL_WEB_DIR`         | The built staff app, when not in its repository place | none    |

Background jobs that failed every retry are in `pgboss.job` under `outbox-dead`; the server log has `background job failed`. Migrations (the admin URL) also install the job queue, so a server without it needs them run once.

With an external database, the owner must be able to create roles on the first migration, and `clinickel_app` then needs a login: `alter role clinickel_app login password '...'`.

A hub's data directory holds the database, its passwords and `postgres.log`; copy it only while the server is stopped. After a power cut, just start the server again. To reset a development database, stop the server and delete `apps/server/.data`.

Check it with `curl localhost:3000/health/ready`. Logs are JSON lines on standard output. Quote the `requestId` from an error to find its log line.

## Syncing a hub with the cloud

The owner signs in **to the cloud**, opens "Hub and devices", names the clinic computer and presses "Make a key". Put the two lines shown (`CLINICKEL_CLOUD_URL`, the cloud's HTTPS address, and `CLINICKEL_SYNC_KEY`) in the hub's `hub.env` and restart it. The key is shown once and never committed to the repository; if lost, stop that computer syncing and make another. Demo data must be off.

- The log says `synced with the cloud`, or `sync with the cloud failed` with a code: `unauthenticated` (key wrong or revoked), `conflict` (hub and cloud on different versions: update the older), anything else is usually no internet. It retries by itself.
- The activity log is copied both ways with the records. `restore` (below) does this itself. A database restored or copied to a second machine any other way, the cloud's included, must get a new server ID before use, as its owner: `CREATE OR REPLACE FUNCTION app.server_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT '<new UUID>'::uuid $$;`. Otherwise the tamper check reports its new entries.
- **Restoring the cloud from a backup:** restore, set the new server ID as above, and only then let hubs connect. At its next round each hub notices and sends back what the cloud lost. A hub key made after the backup is gone with it: make another. Without a new ID the hub notices only while the restored logs are shorter than it has read, and the activity log entries the cloud itself wrote and lost stay on the hub alone.
- **The owner is told the clock is wrong:** set the hub computer's date, time and time zone, and switch on automatic time. The warning clears at the next round. Where two people changed the same field apart while it was wrong, check which value stood; both are in the activity log.
- The hub's "Hub and devices" screen shows the last sync, what is waiting and what is held.
- `changes held back from sync` means some records could not be applied and the two do not match. They are in `sync_held`, with the Postgres error code. Usually one mobile number was added as staff on both sides (`23505`): change the number on one of the two records (Staff screen), and both arrive at the next round. Then switch off the one not wanted.

## Signing in

With `CLINICKEL_SEED_DEMO=true` the demo staff sign in with `5550000100` (owner and doctor) to `5550000107`. No message is sent: read the code from `curl localhost:3000/api/dev/messages`. With `pnpm dev:web`, start the hub beside it. The demo clinic has past visits, certificates and a week of bookings; today's queue is added when the hub starts, so restart it on a new day.

**WhatsApp:** open `#/phone` (such as `http://localhost:3000/#/phone`) for a patient's phone, with three demo families' conversations. Write as the patient, have the clinic send a sample of each kind of message, and take away the phone's signal or the clinic's internet. It forgets on restart, and nothing in the clinic answers yet.

- Locked PIN: the person signs in with a code.
- Lost or stolen device: an owner opens their account (top right), unlocks owner actions, and chooses "Sign out device". This works on the hub with no internet.
- Lost authenticator: another owner resets it (`POST /api/identity/reset-second-factor`; a screen comes in 2.7). A clinic's only owner has no self-service recovery: delete their row in `second_factors` as the database owner.

## Unattended build

- Start: `scripts/autopilot.sh --background`. The Mac must stay powered, open and online.
- Watch: `tail -f .autopilot/runner.log`; session transcripts are in `.autopilot/logs/`.
- Stop: `scripts/autopilot.sh --stop` (after the current session) or `--pause` (immediately). `--background` also starts a watcher that pauses at 90% of the session limit; change it with `AUTOPILOT_PAUSE_AT=0.8`, then start again by hand when the limit resets.
- Blocked package: read "Blockers" in STATUS.md and the log, fix the cause, reset its mark to `[ ]`, delete `.autopilot/state.json`, restart.
- "not signed in": run the CLI once and `/login`.
- "still fails after 3 repairs": fix `main` by hand, delete `.autopilot/state.json`, restart.
- After changing the runner's own code, stop it and start it again.

## Setting up clinic devices

A hub listens on two ports: HTTP (`CLINICKEL_PORT`, 3000) and HTTPS (`CLINICKEL_HTTPS_PORT`, 3443). `pnpm dev` listens on this computer only; to try another device, start with `CLINICKEL_HOST=0.0.0.0`, and allow both ports if the computer's firewall asks.

Once the owner has one device working, further ones are easiest from "Hub and devices": scan the code with the new device and compare the fingerprint. For the first device, or by hand:

1. Give the hub computer a fixed address in the router (a DHCP reservation). It copes with a new one, but devices that saved the old address would not find it.
2. On the hub computer, open `http://localhost:3000/#/connect`. It shows the certificate fingerprint and the secure addresses.
3. On each device, on the clinic Wi-Fi, open `http://<hub address>:3000`. Follow the steps shown, comparing the fingerprint before installing.
4. Open a secure address, check that "Keeps the app for offline use" says Passed, test the camera, and install the app.

Prefer the `.local` name: it survives an address change. Android before version 12 may not find it; use the number there.

The certificates are in `<data directory>/tls`. `authority.key` can vouch for this hub to every device that trusts it: never copy it off the computer except into an encrypted backup. If it is lost, the server refuses to start; restore it, or delete the whole `tls` folder, remove the old certificate from every device and set each up again.

### Waiting-room screen

Use a computer, Android box or stick with a current browser, set up like any clinic device (above), or a second display on the reception computer. Smart-TV browsers have not been tried and may refuse the hub's certificate.

1. On the queue screen choose "Waiting-room screen", pick the language and whether names show.
2. "This device is the screen" (signs you out there), or "Open in a new window" and drag it to the second display.
3. On the screen press "Turn on sound", then "Full screen". Sound must be turned on again after every reload.
4. After a restart open the clinic's address ending `#/tv`. Turn off the display's sleep setting.

To stop a screen, turn it off from the same place.

### Printing tokens

Connect the printer to the reception computer and set it as the default. After giving a token press "Print token"; any open token in the queue can be printed again. The slip is 72 mm wide, for an 80 mm roll; on A4 it sits at the top of the page. In the print dialog turn off headers and footers, and for a roll set the margins to none. No printer has been tried yet.

## A doctor is running late

Queue, "Running late", "Tell patients". Choose how late. Only patients who agreed to messages (recorded on their page, under consent) get a text; phone the others from the list. "Waiting to send" means the message service cannot be reached: phone anyone who cannot wait. Choose "On time again" if the doctor catches up. **No real texts are sent yet** (INTEGRATIONS, SMS).

## Installing a hub

A release is built on the kind of computer it is for (it carries that Node and Postgres):

```bash
pnpm --filter @clinickel/web build
pnpm --filter @clinickel/hub release build 1.0.0 dist/hub-1.0.0
```

Copy the folder to the clinic computer and run, as an administrator:

```bash
sudo ./install.sh --cloud-url https://... --update-url https://... --update-key <public key>   # macOS, Linux
install.cmd --cloud-url https://... --update-url https://... --update-key <public key>         # Windows
```

- Give the sync key as `CLINICKEL_SYNC_KEY=... ` in the environment (`sudo CLINICKEL_SYNC_KEY=... ./install.sh ...`), not as a flag. Leave out both it and `--cloud-url` for a hub that syncs nowhere.
- **Write down the recovery code.** It is printed once; it is also in `hub.env`, which is lost with the computer.
- `--backup-copy-dir <folder on another disk or USB drive>` keeps a second copy of every backup.
- Other options: `--root`, `--user` (the account it runs as; defaults to whoever ran `sudo`), `--port`, `--https-port`, `--database-port`, `--no-service`.
- Installed to `/Library/Application Support/Clinickel`, `/opt/clinickel` or `C:\ProgramData\Clinickel`. It starts at boot (LaunchDaemon, systemd unit `clinickel-hub`, or scheduled task `ClinickelHub`).
- Windows opens both ports on private networks. On macOS allow incoming connections if asked; on Linux open them in the firewall (`ufw allow 3000,3443/tcp`).
- Turn on disk encryption (FileVault, BitLocker, LUKS): the hub's database is not encrypted by Clinickel.
- To change a setting, edit `hub.env` and restart the service. Running `install` again upgrades in place and keeps data, settings and code; do this to replace the supervisor, which does not update itself. Stop the service first: `sudo launchctl bootout system /Library/LaunchDaemons/in.clinickel.hub.plist`, `sudo systemctl stop clinickel-hub`, or `schtasks /End /TN ClinickelHub`.
- The log is `logs/hub.log` in the installation folder (four files of 5 MB at most).

## Publishing an update

```bash
pnpm --filter @clinickel/hub release keygen ~/clinickel-release.key      # once; prints the public key
pnpm --filter @clinickel/hub release build 1.1.0 dist/hub-1.1.0 dist/feed ~/clinickel-release.key
```

Upload the archive, then `<platform>.json`, from `dist/feed` to the update address. One feed holds every platform. **Update the cloud first** if the release adds a migration: hub and cloud on different versions do not sync. Keep the private key off the repository and backed up; hubs accept nothing else, and changing it means reinstalling each.

A hub checks every six hours, downloads in the background, and applies between 02:00 and 05:00 (`CLINICKEL_UPDATE_HOUR`) or when it next starts. It copies the database, tries the new version where no device can reach it, and goes back if it does not come up. `state.json` shows `current`, `previous` and `bad` (versions never tried again here). A release that fails only after that trial is not rolled back: publish a fixed, higher version.

## Backup and restore

A hub with a recovery code backs up daily (checked hourly; first ten seconds after start) to `data/backups`, keeping 14. `status.json` there gives the last one and whether the second copy got there; the log says `backup made` or `backup failed`. A backup holds every record, the certificates devices trust, and the sync settings.

To restore, on the same or a replacement computer (install first, then stop the service):

```bash
cd "<installation>"
sudo ./node releases/<version>/hub/cli.mjs verify <file>.backup     # optional: is it whole?
sudo ./node releases/<version>/hub/cli.mjs restore <file>.backup
```

It asks for the recovery code. Data already there is moved to `data.before-restore-<time>`, never deleted; remove it once the restored hub is checked. Everyone signs in again (**signing in by SMS code needs internet**), and a device removed after the backup was made must be removed again. With cloud sync, start the hub and what was entered after the backup returns from the cloud if it had been sent. Use a release at least as new as the one that made the backup. Without `sudo` on Windows: an administrator prompt, `node.exe`.
