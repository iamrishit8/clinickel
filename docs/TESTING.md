# Testing

| Command          | Runs                                                    |
| ---------------- | ------------------------------------------------------- |
| `pnpm check`     | formatting, lint, types, unit and database tests        |
| `pnpm test:unit` | `*.test.ts` / `*.test.mjs` beside the code; no database |
| `pnpm test:db`   | `*.db.test.ts`: anything that starts Postgres           |
| `pnpm test:e2e`  | browser tests in `e2e/` (Playwright)                    |

Run `pnpm test:e2e:install` once, and again after upgrading Playwright. CI runs `check` and, in three parallel parts, the browser tests; the runner runs both before pushing a phase. At a phase review, also run them from a clean clone on Linux (D020).

## Unit and database

- `createTestDatabase()` from `@clinickel/db/testing` gives PGlite as the application role; `freePort()` is there too. A few tests start the real embedded Postgres.
- PGlite has one connection, so anything about concurrent writers needs the embedded Postgres (`jobs.db.test.ts`).
- Faults: `apps/server/src/faults`. `sync-faults.db.test.ts` is a week apart, power and line lost at every step of catching up, redelivery, a wrong clock and a restored cloud; `hub-faults.db.test.ts` uses a real Postgres for a power cut mid-write and a hub replaced from backup; the outbox's cases are in `web/src/device/device.test.ts`. `offline-clinic.db.test.ts` is Phase 3's exit test: three signed-in devices on a hub with the cloud cut off, then hub and cloud compared. `busy-day.db.test.ts` is Phase 4's exit test: 80 patients and three doctors through the hub's routes, with the internet and then the hub out of reach part way, ending with one token each, no number repeated or skipped, and hub and cloud equal. It stands in for the browser's outbox, which is tested in `web`. `e2e/repeat-patient.ts` is Phase 5's exit test: a repeat patient's prescription repeated and signed in a browser, timed against 30 seconds, beside the safety rules' tests in `core/prescribing/safety.test.ts` and `prescribing/safety.db.test.ts`. `sync/testing.ts` sets up a hub and cloud for any test. `billing/exit.db.test.ts` is Phase 7's exit test: seeded random bills, payments, cancellations, refunds, strike-offs, checks, expenses and cash counts through the real commands, after which the database rows, patients' pages, dues, cash drawer, expense book, GST report and Tally ledgers must agree, and both Tally files must pass our reading of Tally's import format. It runs on one server, with both numbering series; nothing is imported into Tally. The power cut stops Postgres at once: it does not lose what the disk had only cached.
- Hub: `apps/hub/src/release.db.test.ts` builds real releases, installs one, and drives update, rollback, restore and a killed supervisor (about a minute, several GB of temporary disk). `backup.db.test.ts` compares every row after a restore; `hub.test.ts` covers signatures, interrupted rollback and service definitions. **Not tested:** registering with launchd, systemd or Task Scheduler; anything on Windows.
- `scripts/autopilot/run.test.mjs` drives the runner against a fake CLI and a local remote.

## Browser

- Playwright starts its own hub on port 3100 with an empty database and the demo clinic (`apps/server/.data/e2e`), so tests can run beside `pnpm dev`. Tests share that database: create what you change.
- The browser tests' hub has no invented visits, queue or bookings (`CLINICKEL_SEED_DEMO_ACTIVITY=false`); a spec that needs them makes its own.
- It first builds `apps/web`, which the hub then serves, as in a clinic. The component gallery is at `/#/gallery`.
- Offline reload through the service worker runs in Chromium only; Playwright cannot do it in WebKit. The WebKit project blocks service workers, because on Linux a page's requests cannot be intercepted once one has taken over.
- Projects: desktop light, desktop dark, Android light, iPhone dark (WebKit).
- Most tests are handed a signed-in owner by stubbing `/api/auth/session` (`signInAs`). `auth.spec.ts` turns that off and signs in for real; codes are limited per number, so each project uses its own staff member.
- Import `test` and `expect` from `e2e/fixtures.ts`. It cuts off the internet (only the hub answers) and fails a test on any uncaught page error.
- The safety check: every rule, unknown medicines included, in `core/prescribing/safety.test.ts`; what it reads and refuses in `prescribing/safety.db.test.ts`; the warning, the reason and the hub out of reach ("Not checked") in `e2e/safety.ts`, inside the patients test.
- Signing: which version stands and which medicines are in use in `core/prescribing/signing.test.ts`; refusals, versions and the audit in `prescribing/sign.db.test.ts`; that signed rows cannot be changed in `db/src/isolation.db.test.ts`; sync in `sync/sync.db.test.ts`; signing, the hub out of reach and the printed sheet in `e2e/signing.ts`, inside the patients test.
- The device outbox and kept records: `apps/web/src/device/device.test.ts` (fake IndexedDB) and `e2e/offline.ts`, run inside the patients test. The medicine catalogue with the hub out of reach (nothing searched or saved, and said so): `e2e/medicines.ts`. Visit notes kept and sent from the device: `device/notes.test.ts` and `e2e/notes.ts`, in the same test.
- Who sees what: `access.db.test.ts` calls every route as each role, and as another clinic holding the first one's record IDs. A new route fails it until listed. `isolation.db.test.ts` checks every table's row-level security.

Matching to the catalogue: rules in `core/paper/match.test.ts`, the doctor's habit and a missing database in `server/src/paper/reading.db.test.ts`. Reviewing a draft: rules in `core/paper/review.test.ts`, the command in `reading.db.test.ts`, the screen with the hub out of reach in `e2e/paper.ts`. Photos of paper: finding, straightening and the warnings on drawn pictures in `core/paper/paper.test.ts`; keeping and showing in `server/src/paper/paper.db.test.ts`; capture, the hub out of reach and the saved page in `e2e/paper.ts`, inside the patients test. Reading: tidying in `core/paper/reading.test.ts`; the Claude adapter against a stand-in client in `adapters/src/reader/claude.test.ts`; asking, waiting with the reader out of reach, failures, permissions and audit in `server/src/paper/reading.db.test.ts`; the simulator's draft on screen in `e2e/paper.ts`. Offline: with no internet a request stays "Waiting to be read"; with the hub out of reach it cannot be asked and the screen says so. **Not tested:** a real camera, real paper or handwriting, or the real reading service.

Booking for a caller runs against the real hub in `e2e/booking.ts`, inside the patients test; `appointments.spec.ts` gives its own answers for attendance, bookings to move, roles and the hub out of reach.

`owner-hub.spec.ts` gives the "Hub and devices" screen its answers itself (a healthy hub, an unwell one, the cloud) and runs axe in both themes at phone and desktop width; the real answers are tested in `apps/server`. The QR code is decoded again in `ui`'s `qr.test.ts`; no phone camera has scanned it.

The hub's HTTPS listens on 3543. `connect.spec.ts` starts its own Chromium that trusts just the hub's key, with a fake camera, and reaches the hub by its network name. Nothing is installed in the computer's trust store. It does not show that Android, iOS or Windows accept the certificate.

## Speech bake-off

Run by hand with real keys; it costs money and is not part of `pnpm check`. Have several people, in a real clinic room, read the sentences in `docs/bakeoff/sentences.json` (invented) and save each recording (WAV, WebM, OGG or M4A, under 30 seconds) in one folder. Copy that file there as `samples.json`, setting each `file` and correcting `said` to what was really said: Hindi in Devanagari, English in Latin letters, numbers as digits. Then:

```
CLINICKEL_SARVAM_API_KEY=… CLINICKEL_DEEPGRAM_API_KEY=… node apps/server/src/dictation/bake.ts <folder>
```

A service that writes a Hindi word in Latin letters, or a number in words, is counted wrong; read its output before deciding on a close result. Use no real patient's details, and keep recordings out of the repository.

## Accuracy scorecard

The results are in [ACCURACY.md](ACCURACY.md), with every earlier measurement. The test sets are `accuracy/paper.json` and `accuracy/dictation.json`: invented pages and dictations, what is really on each, and a recorded answer with mistakes written in. No key is needed:

```
node apps/server/src/accuracy/scorecard.ts
```

Run it after changing a set, tidying, matching, learning, the review rules or the demonstration catalogue: `pnpm check` fails while the history is out of date, and whenever a wrong medicine or dose could be added without a tick (the Phase 6 exit). Add a case for each mistake found in real use.

To measure a real reader (costs money; not part of `pnpm check`), set `CLINICKEL_CLAUDE_API_KEY` and add `dictation`, for the set's transcripts, or `photos <folder>`. The folder is outside the repository and holds JPEG photos, each cropped to the page, and `cases.json`:

```json
[
  {
    "file": "001.jpg",
    "adult": true,
    "truth": [
      {
        "name": "Febrinil",
        "medicine": "demo:Febrinil:Paracetamol:tablet:650 mg",
        "strength": "650",
        "frequency": "1-0-1",
        "duration": "3 days"
      }
    ]
  }
]
```

`medicine` is the id in the demonstration catalogue (brand, salts, form, strength), or `null` where it has none, so a real clinic's brands score on name and figures only. Use only consented, anonymised photos: each goes to the reading service.

Columns: **right**; **left blank** where something was there; **wrong**, which includes anything made up; **shown as sure**, wrong with no doubt marked on screen; **needing no tick**, wrong and addable without one. A medicine missed altogether is counted apart, and again where the draft did not say something was left out. Not scored: complaints, diagnosis and other note text, dates, follow-up, where on the photo each box sits, and speech to text (next section).

## Accessibility and visual

- `e2e/accessibility.spec.ts` runs axe (WCAG 2.2 AA and best practice) on the gallery, its overlays and states, and the shell, in both themes and all four projects. Add each new screen or overlay there. Axe does not judge contrast inside charts or of focus rings; `tokens.test.ts` holds those pairs.
- Hindi: `e2e/language.spec.ts` looks for English left on the shell, switches language offline and checks that tab labels fit; axe and pictures cover Hindi too. A new screen goes into its list of screens.
- `e2e/visual.spec.ts` compares pictures with `e2e/__screenshots__`. It runs only on macOS outside CI and is reported as skipped elsewhere (D035). After an intended change, run `pnpm test:e2e visual --update-snapshots` and look at every changed picture before committing it. A macOS upgrade may need the same.
- `apps/web/src/gallery/coverage.test.ts` fails when `packages/ui` exports a component the gallery does not show.
