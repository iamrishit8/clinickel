# Architecture

The target design is PLAN.md section 2. This file records what exists and must be kept current.

## Exists now

| Path                 | Contents                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| `apps/server`        | API server for cloud and hub: config, logging, errors, health, write pipeline, outbox worker                 |
| `packages/core`      | Module list, `AppError`, permissions, sections per role; business rules arrive per phase                     |
| `apps/web`           | Staff app: the shell (navigation, palette, connection) and the component gallery                             |
| `packages/ui`        | Design system: tokens, themes, typography, fonts, components and charts                                      |
| `packages/i18n`      | Interface text in English and Hindi, language choice, number and time formats; React provider at `/react`    |
| `packages/adapters`  | Outside services, each with a simulator: SMS so far                                                          |
| `packages/contracts` | Shared API types and input schemas                                                                           |
| `packages/db`        | Schema, migrations, tenant policies, embedded Postgres, seeds, job queue                                     |
| `apps/hub`           | Hub packaging: release builder, installer, supervisor, updates and rollback                                  |
| `scripts/autopilot`  | Build runner: `status` (progress file), `limits` (session outcome), `session` (spawns the CLI), `run` (loop) |

## Server

- `CLINICKEL_MODE` picks `cloud` or `hub`. Same code; the cloud sends HSTS; the hub runs its own HTTPS listener (below). The mode appears in health reports and the start log.
- Offline: the server needs no internet and no cloud keys to start or to report ready. Health checks cover local dependencies only.
- Failed requests return `ErrorResponse` (`contracts`). Throw `AppError` (`core`) for expected failures; anything else becomes a generic 500.
- Validate request input with `parseInput` (`validate.ts`).
- Serves the built staff app (`apps/web/dist`) if it exists: hashed assets are cached for good, everything else is rechecked, API answers are never cached. The app's service worker keeps a copy for opening offline (D031).
- `GET /health/live`: the process is up. `GET /health/ready`: runs the registered `HealthCheck`s, 503 if one fails. The database is registered.
- Source runs directly on Node (type stripping), so relative imports end in `.ts`.

## Hub on the clinic network

- `apps/server/src/hub` (D050): `certificates.ts` (authority and server certificate), `store.ts` (`<data directory>/tls`), `network.ts` (names devices use), `listen.ts` (HTTPS listener, renewal), `access.ts` (what plain HTTP may do, `/connect/info.json` and `/connect/clinickel-ca.crt`).
- `apps/web/src/connect` is `#/connect`: certificate steps per platform and checks of offline copy, installation and camera. A browser on plain HTTP from another device sees only this screen.
- **Offline:** no internet is used at any step. A change of address is picked up within a minute.

## Hub packaging

- **Release** (`apps/hub/src/build.ts`, D055): a self-contained folder for one platform: the server and tools bundled to one file each, migrations, web app, Postgres and Node.
- **Installed:** `supervisor.mjs` and its own `node`, `releases/<version>/`, `state.json` (which release), `hub.env` (settings), `data/` (database, `tls`, `backups`), `logs/`.
- **Supervisor** (`supervisor.ts`): started at boot by the operating system; runs the current release's server, restarts it, fetches and applies updates (`stage.ts`, `update.ts`, D056). It asks the server to stop over the Node IPC channel, and the server stops when that channel closes.
- **Backup** (`apps/server/src/backup`, `packages/db/src/snapshot.ts`, D057): the running server writes an encrypted file daily; `restore.ts` rebuilds a data directory from one.
- **Offline:** installing, starting, backing up, restoring and rolling back use no internet. Only fetching an update does; without it the check is logged and tried again later.

## The owner's "Hub and devices" screen

- `apps/web/src/hub`, owner only, after the second factor (D058): health, a QR code for a new device, signing devices out; in the cloud, letting hubs in.
- `GET /api/hubs/health` (`server/src/sync/health.ts`): held changes and sync standing from the database (`syncStanding`), and on a hub the computer's facts (`server/src/hub/machine.ts`): `backups/status.json`, the updater's `state.json` (`CLINICKEL_HUB_STATE`, set by the supervisor), free disk, addresses and certificate fingerprint. A missing or damaged file is reported as not known.
- What counts as a problem is `hubWarnings` (`core/sync/health.ts`).
- **QR:** drawn on the device (`ui` `QrCode`). It holds only `http://<hub address>:<port>/#/connect`; the new device then trusts the certificate and signs in as usual.
- **Offline:** read when asked. With the hub out of reach the last answer stays, marked as old; nothing can be changed or signed out. None of it needs the internet.

## Clinics and people

`users` is a mobile number that signs in, shared by all clinics. A `membership` is that person in one clinic: name, roles, registration number, branches (all, or those in `membership_branches`) and whether active (D037, D038). `Actor.staffId` is the membership ID and `Actor.roles` its roles.

The commands and queries are in `apps/server/src/identity`; rules and permissions in `core/identity`; input schemas and mobile-number normalisation in `contracts`. Changes to a clinic's people and branches lock the clinic row first, so "one owner and one open branch remain" holds under concurrent requests. `identity/routes.ts` serves them under `/api/identity`, writes requiring an `Idempotency-Key`; the screens are in `apps/web/src/setup`.

- **Offline:** all of it works on the hub with no internet. For sync (3.2): a user's ID is local to its database, because hub and cloud can each meet a new number while apart. Send the phone number with a membership and let the receiver call `app.user_id_for_phone`.

## Clinic setup

The owner's Settings screen walks through clinic and branches, opening hours, doctors, fees and letterhead; the Staff screen is the same list of people (D048).

- `opening_periods`: a branch's week, several stretches a day, day 1 being Monday, times as `HH:MM` clinic time. Saved as a whole week. Rules in `core/identity/hours.ts`.
- `doctor_profiles`: one per doctor's membership: qualifications, consultation and follow-up fee in paise, and the days within which a visit is a follow-up. 4.x and 7.x read these.
- `letterheads`: one per clinic: tagline, foot and a PNG or JPEG logo kept in the row, so it prints and syncs with no file store. Names, addresses and registration numbers are not copied into it. `apps/web/src/setup/Letterhead.tsx` draws it; 5.7 prints it.
- Which steps are done is worked out from the records (`setupProgress`), never stored.
- `GET /api/identity/setup` is for all staff and holds no phone numbers.
- **Offline:** read from and written to the hub, so it works with no internet. A device that cannot reach the hub saves nothing and says so, keeping what was typed; the same save sent again is made once. Nothing is kept on the device. Between hub and cloud, the later save of a profile or the letterhead wins as a whole; hours follow the rules below.

## Doctors' schedules

Rules are in `core/scheduling`, commands in `apps/server/src/schedule` (`/api/schedule`), screens in `apps/web/src/schedule`: the owner sets weeks in Settings, and Appointments shows a date's slots and the holidays (D061).

- `doctor_schedules`: one row per doctor and branch holding the whole week as sessions (day, start, end, minutes per patient, walk-in places, online limit). Read with the rest of the clinic's setup. A week at a closed branch, or one its doctor has left, is kept but not in force (`schedulesInForce`).
- `holidays`: first to last day, for the whole clinic, a branch, a doctor, or both. Cancelled, never removed.
- `doctorDay` gives a date's slots and `placesLeft` applies the quotas. Bookings, at the desk and online, use both on the server with the clinic row locked.
- **Offline:** on the hub all of it works with no internet. A device that cannot reach the hub saves nothing and keeps what was typed; a resent save is made once. The day view already loaded stays, marked as earlier; nothing is kept on the device. Between hub and cloud a week wins as a whole by the later save, and holidays are merged record by record.

## Appointments

Rules are in `core/scheduling/appointment.ts`, commands and reads in `apps/server/src/appointments` (`/api/appointments`), screens in `apps/web/src/appointments` inside the Appointments section: Day, Book, To move, Holidays (D062).

- `appointments`: patient, branch, doctor, date, time, status (`booked`, `cancelled`, `no_show`, `attended`), channel (`phone`, `desk`, `online`) and cancel reason. Never removed. No unique constraint on a slot.
- Booking and moving lock the clinic row, then check the slot with `openSlots` and that the patient is not already booked with that doctor that day, across merged records.
- A change names the date and time the person saw; one moved since is refused.
- `appointmentProblem` finds bookings that a holiday, a changed week or two sides booking apart have left without a place. They are worked out when read, and listed under To move.
- Each read records which patients were shown.
- **Offline:** on the hub all of it works with no internet. A device that cannot reach the hub queues nothing: no slot is called free, and a change is not made and says so. Between hub and cloud each appointment is merged as one record.

## Walk-in tokens and the queue

Rules are in `core/queue`, commands and the read in `apps/server/src/queue` (`/api/queue`), the screen in `apps/web/src/queue` (D063, D064; FLOW "Token").

- `queue_entries`: patient, branch, doctor, date, number, status (`waiting`, `vitals`, `ready`, `consulting`, `done`, `left`), the booking it came from, and when each stage began. Never removed. No unique constraint on a number; a repeated one is shown on both rows.
- **Numbers** run from 1 for each doctor, branch and day. Checking in locks the clinic row and takes one more than the highest in the database and the highest the device says it has been shown (`lastNumber`, kept in `localStorage`).
- **One issuer:** a database with a hub registered (the cloud's) refuses to give or move tokens and the screen is read-only there. A hub's own database has none registered.
- Checking in marks today's booking with that doctor `attended`; a token marked `left` gives it back.
- A move names the status the person saw. One patient at a time is `consulting` with a doctor.
- **Priority** (D065; `core/queue/priority.ts`): `priority` (`none`, `elderly`, `emergency`), `priority_reason` and `went_ahead`. The read works out each waiting patient's `turn`: emergencies by number, then the elderly ahead of their number but never twice running while others wait. `went_ahead` is set when someone is called past an earlier patient without priority, so the rule holds across screens and restarts. Changes go to `/api/queue/priority` with a reason and the priority the person saw. `turn` is a suggestion: staff may call anyone.
- **Wait** (D066; `core/queue/wait.ts`): the read gives each patient yet to be seen a `wait`, either `{ state: 'expected', from, to }` in minutes from now or the reason there is none (`not_started`, `paused`, `unknown`). Worked out at each read from the queue's own times; nothing is stored. Null where tokens are only read, and the screen drops it when its queue is not current.
- The screen asks every 5 seconds. Each person is logged as seeing each patient through the queue at most once an hour.
- **Offline:** on the hub all of it works with no internet. A device that cannot reach the hub keeps token requests in its outbox, with no number until the hub gives one; patients registered meanwhile can be chosen; the age rule is applied when the hub gives the token. The queue stays on screen, marked as earlier with its last order and no waits, and moves and priority changes are not saved. A request sent after its day is refused, and asking again for one still waiting adds nothing.
- **Day view** (D070; `web/queue/DayView.tsx`, `core/queue/day.ts`): a receptionist's Today page, per doctor: who is in, who is next, how many wait, and who is booked and not here. It reads `/api/queue/day` only; arrivals go through the same check-in as the queue screen.
- **Token slip** (D070; `web/queue/useSlipPrinter.tsx`): drawn on the device and printed through the browser's print dialog, from the "given" message or a token's row. No server call, so a number already shown can be printed with the hub away.

## Late-doctor alerts

`core/queue/delay.ts` holds who is told, the words and how long a text is worth sending. `server/src/queue/delay.ts` reads and records an alert (`/api/queue/delays`, `/api/queue/tell-delay`): a `delay_notices` row and one `delay_messages` row for each expected patient, in one transaction with the `delay.told` event. Its handler queues one job per text on the `send` queue; `delay-delivery.ts` hands it to the `Sms` adapter, outside any transaction, then records the result. Both tables stay on the server that sends (D069). The panel is `web/src/queue/LateAlerts.tsx`.

## Waiting-room screen

`#/tv` (`apps/web/src/tv`) is outside sign-in: it holds a screen secret in local storage and asks `POST /api/tv/board` every 3 seconds (`server/src/queue/screens.ts`). The server builds the board from today's queue: short names (`core/queue/screen-name.ts`), the order of calling, waits, and the calls (a token with the doctor or at vitals, identified by when it was sent, so calling again is a new call). The screen speaks new ones with the browser's voices in its own language, not the device's. `waiting_screens` is tenant-protected, never deleted from, and not synced (D068).

## Public pages

`apps/server/src/visit` serves `/api/public` (cloud; a hub only with demo data) and `/api/site`; rules are in `core/visit`, the pages in `apps/web/src/visit` (`visit.html`), the door poster and token codes in `apps/web/src/queue` (D067).

- No session: the clinic comes from the address, and everything runs as `system` under `visit.read` and `visit.book`, through `query` and `execute` like any other request.
- `#/book/<clinic>[/<branch>]` books: clinic, slots (`openSlots` with `by: 'online'`), code, proof, booking.
- `#/v/<clinic>/<id>` follows an appointment or a queue entry, asking every 15 seconds.
- **Offline:** on a hub clinic the cloud takes bookings from its online places while the clinic's internet is down, and they reach the hub when it returns; clashes are listed under To move. For what the pages show, see D067.

## Roles and permissions

A `Permission` is one action and the roles that may do it; `execute` and `query` refuse anyone else. Sets live in `core/<module>/permissions.ts` and are gathered in `core/access-matrix.ts` (the matrix is in SECURITY.md, D043). A new set goes into `ALL_PERMISSIONS`, a new route into `apps/server/src/access.db.test.ts`. The app uses `sectionsFor` and `usableRoles` only to choose what to show.

- **Offline:** the hub decides from its own memberships, with no internet. A device that cannot reach the hub shows the screens of the roles it last heard of, which hold no clinic data; the next request is judged by the current roles.

## Patients

`apps/server/src/patients` serves `/api/patients`; matching and ages are in `core/patients`, the screens in `apps/web/src/patients` (`#/patients` and `#/patients/<id>`). Family means the records sharing a number. A merge only sets `merged_into_id` (D045): **anything that stores a `patient_id` keeps it, and reads a person's records across `patientGroup`**, resolving a given ID with `currentPatients`. Changes lock the clinic row, so two desks cannot register one person twice.

- **Offline:** all of it works on the hub with no internet. A device that cannot reach the hub saves nothing: the form keeps what was typed and says so, and resending the same details carries the same idempotency key (`auth/useRepeatablePost.ts`, which every write of a patient, consent or setup uses; keep the dialog open to retry). What was already loaded stays on screen, marked as earlier. Queueing on the device comes in 3.4; for changes made apart on hub and cloud see "Conflict rules".

## Consent

`apps/server/src/consent` serves `/api/consent`; rules and the versioned wording are in `core/consent`, and the section on a patient's page in `apps/web/src/patients/Consent*.tsx`. `consent_events` is a ledger: the application may only insert and read. What stands is derived on each read from every record in the patient's group (a withdrawal stands until an agreement recorded knowing of it, listed in its `answers`): `not_recorded`, `given`, `withdrawn` or `renew`. **Before sending or sharing anything, ask `consentOf` and go ahead only on `given`.** Released wording is never edited; add a version (a test holds the old one).

- **Offline:** works on the hub with no internet. A device that cannot reach the hub records nothing and says so, and resending carries the same idempotency key. Nothing is stored on the device. Decisions made apart on hub and cloud need a rule in 3.3.

## Patient summary

Rules in `core/encounters/summary.ts`, commands in `apps/server/src/encounters` (`/api/clinical`), screen `apps/web/src/patients/ClinicalSummary.tsx`, at the top of the patient's page for doctors (D072).

- `clinical_entries` is a ledger of allergies, conditions, medicines and "no known allergies". Taking an entry off adds a row naming it (`ends_id`, `stopped` or `mistake`); `clinicalStanding` works out what stands.
- Allergies are `listed`, `none_known` or `not_recorded`. A listed allergy outweighs "none known", which lapses once an allergy is added or taken off after it.
- Entries of merged records show together and part again when separated. A new entry goes on the record in use.
- The last visit is the latest token marked done. The summary also shows the latest visit note from before today. Unsigned prescriptions are not in it, and the screen says so; signed ones show under current medicines while their course runs (`medicinesInUse`).
- **Offline:** read and written on the hub, with no internet. Nothing is kept on the device: a summary already on screen stays, marked as earlier; one not loaded, or the device's copy of a patient, says "Not checked". A save that cannot reach the hub saves nothing and keeps what was typed.

## Handwriting

Rules in `core/encounters/ink.ts`, server in `apps/server/src/encounters` (`/api/clinical/ink`, `/save-ink`), screen `apps/web/src/patients/ink`, device side `apps/web/src/device/ink.ts` (D081). Doctors only, with the visit note's permissions.

- `ink_entries` is append-only. A sheet is every stroke added for one patient record, doctor and date, less every one rubbed out.
- A save sends only what was drawn and rubbed out since the device last heard from the hub. `/save-ink` alone takes a large body (`MAX_INK_BODY`).

## Accuracy scorecard

A developer tool, not part of the running product. Scoring rules in `core/accuracy`, over what `core/paper/offered.ts` fills into the review screen; test sets, history and the published page in `docs`; the runner in `apps/server/src/accuracy` (D092).

## Photos of paper

Image rules in `core/paper` (plain pixels, no library), server in `apps/server/src/paper` (`/api/paper/list`, `/page`, `/keep`), screen `apps/web/src/patients/paper` (D084). Doctors only, with the visit note's permissions.

- The photo comes from the device's own camera through a file input. On the device: `findPage` marks the corners (a person can move them), `straighten` flattens the page, `checkPage` warns of blur and glare, or says "Not checked".
- The straightened JPEG (at most 1800 px and `MAX_PAGE_IMAGE`) is sent through the outbox, so it is kept with the hub out of reach. The original photo is not kept.
- `paper_pages` is append-only and synced; the picture is base64 text in the row. Lists carry no pictures; each is asked for on its own, and both are logged.
- **Matching** (D087): `core/paper/match.ts` says which catalogue medicine each line of a draft may be. `/api/paper/list` works it out each time a read page is shown (`server/src/paper/matching.ts`): the clinic's list and the medicine database, plus how often the asking doctor has lately prescribed each for adults. Nothing is stored.
- **Reading** (D086): `/api/paper/read` adds a row to `paper_reading_requests` and the event `paper.read_asked`, which queues a job on the `read` queue. The job calls the `PageReader` adapter, `core/paper/reading.ts` tidies the answer, and it is added to `paper_readings` (a `PaperDraft`, or why there is none). Each field has its text, confidence (`high`, `medium`, `low`, `unreadable`) and place as fractions of the straightened page. `/list` returns the state of each page's latest request; the screen asks again every 3 s while one waits. Nothing in a draft enters notes, prescriptions or safety checks by itself.
- **Review** (D088): `patients/paper/Review.tsx` shows the photo beside the draft, each field tied to its `region`. `/api/paper/use` checks the ticks (`core/paper/review.ts`), among them that the medicines were counted against the paper (D093), appends to the doctor's note and prescription for today and adds to `paper_reviews`, in one transaction; `/set-aside` adds the other outcome. The ledger is append-only and synced; `/list` returns each page's outcome.
- **Learning** (D089): `core/paper/learning.ts` works out, from the asking doctor's last 200 used pages (`paper_reviews` against the draft), the abbreviations they write out, misread words they put right, their notation for frequency and duration, and the medicine they meant by what is written. Nothing is stored. `/list` returns `learnt` (text to pre-fill, by field) and matching takes the medicine choices (doubt `learnt`); every filled field needs a tick, which `/use` enforces. With no hub there is no draft, so nothing learnt is shown.
- **Offline:** photographing and keeping work with no hub. Reading waits for the internet. Reviewing needs the photo and draft from the hub; nothing is added while today's note or prescription has changes still on the device, which would clash; if the hub is lost before adding, nothing is written, and the ticks stay while the record is open (not across a reload).

## Visit notes

Rules in `core/encounters/notes.ts`, server in `apps/server/src/encounters` (`/api/clinical/notes`, `/save-note`), screen `apps/web/src/patients/VisitNote.tsx` under the summary, device side `apps/web/src/device/notes.ts` (D073).

- `visit_notes` holds one row for each section (complaints, examination, diagnosis, plan) of one doctor's note on one patient and date. Each doctor writes their own and reads all.
- A save sends the note as the doctor had it (`seen`) and as it is now. Only changed sections are written; one changed elsewhere meanwhile refuses the save, and the doctor chooses.
- A note can be written on its date and the next. Signing and versions are 5.7.
- **Offline:** every change is written to the device (`notes` in IndexedDB) before it is sent, and removed once the hub has it. With the hub out of reach it waits, survives reloads and sign-out, and goes when its writer is next signed in and connected. Saved text the device never loaded reads "Not loaded".

## Dictation

A doctor records on the visit note. The device cuts the recording into clips of 25 seconds, keeps each in IndexedDB (`device/clips.ts`) and sends it to `POST /api/dictation/transcribe`. The server authorises, records in the audit log that it is leaving, then calls the `Transcriber` adapter outside any transaction and answers the words; it keeps neither. The device drops the sound once it has the words. `splitDictation` (`core/dictation`) sorts them by spoken headings; the doctor edits, places each part and adds it to the note draft, which saves as any typing does. With the hub or the service out of reach, the clip waits and is tried again.

**Medicines said** (D091): on "Find the medicines", `POST /api/dictation/medicines` records the asking, sends the checked words to the `SpokenReader` adapter outside any transaction, and `tidySpoken` (`core/dictation`) turns the answer into a medicines-only `PaperDraft` with the words each part came from. It is matched as a page's is, answered and not kept. `patients/SpokenMedicines.tsx` reuses the paper review's medicine fields and rules; `/add-medicines` checks the ticks (`reviewProblem`) and appends to today's unsigned prescription (`prescribing/append.ts`, shared with paper).

- **Offline:** with the hub or the reading service out of reach it says "Not checked"; the words stay, medicines can be typed, and nothing is queued. A review is held only on screen and is lost on reload or on leaving the patient; if the words were already added to the note they are safe there. Adding is refused while today's prescription has changes still on the device.

## Medicine catalogue

Two sources searched as one (D074): the connected drug database (`packages/adapters/src/drugs`) and `medicines`, those a clinic added. Ranking is in `core/prescribing/search.ts`, the server in `apps/server/src/prescribing` (`/api/medicines/search`, `/own`, `/add`, `/remove`), screens in `apps/web/src/medicines` (on Consultations).

- A medicine is a brand (or none), one to eight salts each with a strength, and a form. Added ones are taken off the list, never deleted or edited. A prescription must copy the words, not only point at the row.
- Search: every word typed must be found, by its beginning. Words of four letters or more may be respelt by one (two from six letters); figures never. A match that needed respelling is marked `exact: false`, ranked after the others, and not picked by Enter alone.
- `MedicineSearch` is the picker for the prescription writer (`SearchPicker` in `ui`).
- **Offline:** the hub holds both sources, so search and changes work with no internet. A device that cannot reach the hub says it cannot search or save; nothing of the catalogue is kept on it, and typed input stays. Added medicines sync both ways; the later change wins.

## Prescriptions

Rules in `core/prescribing/line.ts`, server in `apps/server/src/prescribing/prescriptions.ts` (`/api/prescriptions/read`, `/save`), screen `apps/web/src/prescriptions` under the visit note, device side `apps/web/src/device/prescriptions.ts` (D075).

- `prescriptions` holds one row for one doctor, patient and date: the lines (`jsonb`) and the advice. Doctors write their own and read all.
- `lineProblems` decides whether a line says enough; the screen and the server both use it. `readFrequency` and `readDuration` read what was typed and never guess at figures.
- A save sends the prescription as it was seen and as it is now, and is refused if the saved one is neither.
- The safety check is below. `prescriptions.overrides` holds the reasons given against its warnings.
- **Offline:** as for visit notes. Both use `device/drafts.ts` and `patients/useDraft.ts`: written to the device first, sent when the hub answers. Medicines cannot be searched without the hub, but a name can be typed. A line still being filled in is not kept.

**Safety check** (D077): `checkSafety` in `core/prescribing/safety.ts`, server `prescribing/safety.ts` (`POST /api/prescriptions/check`, the lines on screen, saved or not), screen `SafetyPanel.tsx`.

- Reads allergies and current medicines from `clinical_entries`, facts from the drug database; stores nothing. A view is logged.
- Returns `warnings` and `notChecked`. Anything that reads one must read both.
- `unexplained(warnings, overrides)` is what signing refuses.
- Current medicines are the typed ones and those of signed prescriptions, not counting the asking doctor's own signed prescription of that visit.
- The screen asks again when the lines change, the record changes on the page, or the window regains focus.

**Signing and printing** (D078): rules in `core/prescribing/signing.ts`, server `prescribing/sign.ts` (`POST /api/prescriptions/sign`), screen `Signing.tsx`, `SignedPrescriptions.tsx`, `PrintSheet.tsx`.

- `signed_prescriptions` is append-only, one row a version, synced both ways. The version that stands is the highest for its record, doctor and date, then the latest signed (`currentVersions`); records merged later each keep theirs (D082). A signing refused because the hub holds something else brings the screen up to date (`useDraft.reload`).
- The request names the content signed, which must equal what the hub has saved, and the safety findings the doctor was shown (`findingsOf`). The check runs again; a new finding or an unexplained severe warning refuses.
- Each row holds the letterhead, branches, doctor, registration number, patient and safety report as they stood. Only the logo is taken from today's letterhead.
- `/read` returns the signed versions. "Repeat last" takes a signed one where there is one.
- The sheet is drawn from the signed row and printed by the browser, which also saves the PDF. It is in English.
- **Offline:** signing needs the hub and no internet. With the hub away nothing is signed or queued, and the draft stays on the device. A version already on screen can be printed; none is stored on the device.

**Quick add** (D076): rules in `core/prescribing/habits.ts`, server in `prescribing/templates.ts` (`/api/prescriptions/habits`, `/templates/save`, `/templates/remove`), screen `QuickAdd.tsx` and `Templates.tsx`.

- `prescription_templates` holds a doctor's named templates, taken off with `removed_at`, never deleted.
- Usual medicines are not stored: they are worked out from the doctor's latest 500 prescriptions, and doses only from those for adults.
- A template or the last prescription is laid over today's with `addToPrescription`: nothing written is changed, and a medicine already there is not repeated.
- **Offline:** templates and usual medicines as last loaded are kept on the device (`habits` table) and work with a tap. Repeating needs the earlier prescription, so the hub, unless it is already on screen. Saving and removing templates need the hub and say so.

## Vital signs

`vital_readings` is a ledger (D079): the application may only add. A row holds what was measured at `taken_at`, or names the row it strikes out and holds nothing. `standingReadings` (core) decides what stands, over all records merged into a person. Screens record through the device outbox (`/api/vitals/record`), so a hub out of reach changes nothing for whoever measures; history and growth charts are read live and are missing then, which the page says.

Growth references are L, M, S by age in days in `core/vitals/growth-data.ts` (weekly to 13 weeks, monthly after, linear between). `childFor` says whether a chart may be drawn, `standingOf` places a reading, `growthChart` gives the percentile lines; `CurveChart` (ui) draws them.

## Certificates and letters

Medical and fitness certificates and referral letters (D080): rules in `core/certificates`, server in `apps/server/src/certificates` (`/api/certificates/read`, `/issue`, `/cancel`), screen `apps/web/src/certificates`. What every printed clinical document shares is in `apps/web/src/documents/PrintedSheet.tsx`; the letterhead snapshot in `server/src/identity/sheet.ts`.

- `certificates` and `certificate_cancellations` can only be added to. A certificate keeps its content, the letterhead, doctor and patient as they stood, and a random `code`.
- The printed QR code is `<public site>/visit.html#/c/<clinic>/<code>`, the address composed at printing from `/api/site`. With no public site it is left off, and the screen says so.
- `/api/public/certificate` answers whoever has the code with the clinic, doctor, registration number, patient's name, type, dates and whether it is cancelled: never the illness or a referral's reason. A copy that has not heard from the clinic lately says a cancellation may be missing.
- **Offline:** issuing, cancelling, the list and printing need the hub and no internet. Nothing is queued: with the hub away the screen says so and what is typed stays until the page is closed or reloaded. Checking a code needs the certificate to have reached the cloud; until then the page says it was not found, and why that can be.

## Billing

The price list, GSTINs and bills (D094, D095): rules in `core/billing`, server in `apps/server/src/billing` (`/api/billing/prices`, `/services/save`, `/gstin`, `/day`, `/patient`, `/issue`), screens in `apps/web/src/billing` (the Billing section and "Bills" on the patient's page).

- `services`: the items a clinic charges for, each exempt or at a GST rate, price inclusive. Consultations are priced from `doctor_profiles`, not listed again.
- `tax_registrations`: a branch's GSTIN, or none.
- `bills` can only be added to. A bill keeps its lines, the tax in each, totals, and the clinic, branch and patient's name as they stood. Money is whole paise. Payments (7.2) and credit notes (7.3) refer to a bill; nothing rewrites it. Read a patient's bills across `patientGroup`.
- `upi_accounts`: a branch's UPI ID, or none.
- `payments`, `advance_uses`, `payment_checks` can only be added to (D096). `apps/server/src/billing/standing.ts` adds up what a bill has had and what advance is held across `patientGroup`; routes `/upi-id`, `/upi/code`, `/upi/status`, `/pay`, `/payment-check`. UPI goes through `UpiGateway` (D097).
- `credit_notes` and `refunds` can only be added to (D098, D099). A struck-off payment is a `payment_checks` row with a reason. Money held for a patient is added up in `moneyOf` (`standing.ts`) from advances, money paid over on bills, advance used and refunds; routes `/dues`, `/cancel`, `/refund`, `/strike`. `billsWithDues` in `db` repeats the counting rule in SQL: change it with `billStanding`.
- `discount_limits` (by role), `discount_requests` and `discount_decisions` (D100; both only added to). `apps/server/src/billing/discounts.ts`; routes `/discount-limit`, `/discounts`, `/discounts/waiting`, `/discounts/ask`, `/discounts/decide`, `/discounts/issue`. A bill keeps `discount_paise`, its reason and the request it was issued on; each line keeps its share. `/discounts/waiting` gives counts only and is polled every 10 s through `poll` (`api.ts`), which does not hold off the idle limit.
- `cash_openings` and `cash_counts` (D101; both only added to, latest stands). `apps/server/src/billing/cash.ts`, rules in `core/billing/cash.ts`; routes `/cash`, `/cash/open`, `/cash/count`. Expected cash is the opening plus cash payments that count, less cash refunds and cash paid for expenses, by branch and day. A count stores what the ledgers said, so later changes show.
- `vendors` (closed, never removed), `expenses`, `expense_payments`, `expense_strikes` (the last three only added to; D102). `apps/server/src/billing/expenses.ts`, rules in `core/billing/expenses.ts`; routes `/expenses`, `/expenses/record`, `/expenses/pay`, `/expenses/strike`, `/vendors/save`. What is owed is added up from the entries that are not struck off. An expense keeps the vendor's GSTIN as it was. Offline: the hub records all of it without the internet; a device with no hub records and queues nothing, and says so.
- GST report and Tally export (D103): no tables of their own. `apps/server/src/billing/gst.ts` reads the ledgers; figures in `core/billing/gst.ts`, Tally XML in `core/billing/tally.ts`, CSV in `core/billing/csv.ts`; routes `/gst` and `/books/file`. A payment on an expense that the other server struck off stays in the Tally file, as the money did move.
- `billLines`, `billTotals` and `billDocument` are used by both the screen's preview and the hub.
- Printed bills and credit notes (D105): `apps/web/src/billing/print`, A4 (`BillPaper`, also the claim pack's bill) and thermal (`Receipt`), through the browser's print dialog. Drawn from the bill the screen holds with no request, so a bill already shown prints with the hub away; the logo and tagline are left off if the letterhead was never read.
- Insurance (D104): `insurance_policies` (edited, never removed); `claims`, `claim_events`, `claim_releases` (only added to; latest stands). `apps/server/src/insurance`, rules in `core/insurance`, screens in `apps/web/src/insurance` (patient page and an Insurance tab on Billing); routes `/api/insurance/patient`, `/open`, `/choices`, `/pack`, `/policies/save`, `/prepare`, `/status`, `/release`. Between hub and cloud a policy takes the later save and the rest are only added; claims made on both while apart can hold one bill twice, which shows on the patient’s page.
- Numbers: one series per branch and issuing server (`H` hub, `C` cloud), restarting each April.
- **Offline:** on the hub all of it works with no internet, discount approval included if the owner’s phone is on the clinic network; away from it the owner answers in the cloud, which needs the hub and cloud to have synced. A device that cannot reach the hub asks for nothing and issues nothing and keeps nothing: the choices stay on screen, and pressing Issue again with them unchanged makes one bill. Between hub and cloud, bills are only added; a price, GSTIN or UPI ID changed on both takes the later save. Credit notes, refunds and strike-offs are the same: recorded by the hub with no internet, a resend records once, and between hub and cloud they are only added. Cash openings and counts are recorded by the hub with no internet, a resend records once, and between hub and cloud they are only added. If both servers gave the same money back or used it while apart, the money held shows below zero for the clinic to collect. Payments work like bills: recorded by the hub with no internet, a resend records once, UPI is then “to verify” unless a gateway answered, and between hub and cloud entries are only added.

## Sign-in

`apps/server/src/auth` serves `/api/auth` (D040 to D042): `service.ts` has the rules' use, `routes.ts` the cookies. Every other route starts with `requireSession`, which builds the `Actor` from an active membership, leaving out `owner` until the second factor is in. Sign-in writes go straight through `withTenant` and append their own audit entries: there is no `Actor` yet, and a wrong guess must be saved although the request fails.

Tables: `devices`, `device_people`, `sessions`, `pins`, `second_factors` (all per clinic) and `otp_challenges` (per number, read through `withPhone`).

## WhatsApp

The adapter is `packages/adapters/src/whatsapp` (INTEGRATIONS "WhatsApp", D107). With demo data, `main.ts` makes the simulator, `server/src/whatsapp/simulator-routes.ts` serves the patient's side under `/api/dev/whatsapp`, and `web/src/phone` draws it at `#/phone`. Nothing is in the database yet, and no server code subscribes to it: the simulator holds events until something does.

**Offline:** `send` rejects while the clinic has no internet, so senders queue a job; incoming messages wait and arrive afterwards. The on-screen phone keeps what it last showed and says it is not connected.

## Writes, events and jobs

All changes to clinic data go through `execute` (`apps/server/src/pipeline/command.ts`); reads that show patient records go through `query`. The only other writers are seeds, sign-in, and sync applying another server's changes.

A command is a `Permission`, a Zod input schema and a `run` function that returns its result, at least one audited record and any events. In one transaction the pipeline: claims the idempotency key, runs the command, saves each event to `outbox_events` with a job for it, and appends the audit entries. The clinic comes from the `Actor`, never from input. Results are stored for replay, so they must be plain JSON.

- **Idempotency:** same key, actor, action and input returns the first result; anything else is a `conflict`. A failed write releases its key. Keys are kept, not expired, because a device can resend after a long outage.
- **Outbox:** `pipeline/outbox.ts` runs the handlers for an event's type and marks it done in one transaction. Handlers write only to the database; an outside call gets its own queued job.
- **Jobs:** pg-boss, schema `pgboss`, installed with the migrations. Job data has IDs only. Failures retry with growing delays (up to 12 times, at most an hour apart), then move to `outbox-dead`. Add new queues in `packages/db/src/jobs.ts`.
- **Reading the log:** `apps/server/src/audit` and `apps/web/src/activity` (D044). Record the changed record itself as `entityType` and `entityId`, with `before` and `after` as flat objects, so the screen can compare them field by field; add the kind's words to `activity.records` and each new action to `activity.actions` in `packages/i18n`.
- **Offline:** all of this is inside the local Postgres, so a hub does it with no internet. Unfinished jobs survive a restart and wait up to a year.

## Sync between hub and cloud

A hub with `CLINICKEL_CLOUD_URL` and `CLINICKEL_SYNC_KEY` runs a round every 15 seconds (`apps/server/src/sync`, D051): pull the cloud's changes, then push its own. The cloud serves `/api/sync/pull` and `/api/sync/push` to hubs, and `/api/hubs` to the owner who registers or revokes them.

- **Change log:** `sync_changes`, filled by the `sync_log` trigger on each synced table. Storage and applying are in `packages/db/src/sync.ts`.
- **Resumable:** each page is applied with its cursor (`sync_state`) in one transaction, and applying a change again does nothing. A hub with an empty database and a key fetches its whole clinic.
- **Applying:** by the conflict rules below; a change breaking a constraint waits in `sync_held`. While anything is held, **hub and cloud do not match**, and the hub logs how many. A membership travels with its phone number, and switching one off ends its sessions on the receiving side.
- **Synced:** clinics, branches, memberships and their branches, patients, consent, opening hours, doctor profiles, letterheads, doctors' schedules, holidays, appointments, queue entries, clinical entries, visit notes, photos of paper, medicines. The audit log too, as below.
- **Audit log:** each server numbers and hashes its own entries as one chain (`origin`). After the records, a round copies entries both ways, unchanged, over `/api/sync/pull-log` and `/push-log` (`db/src/audit-sync.ts`, D052). `position` is the order of arrival and drives the cursors (`sync_state`); the viewer orders by when things happened.
- **Restored cloud:** each pull says which database answered (`app.server_id()`) and how far its logs go. A new ID, or logs shorter than the hub has already read, means a restore: the hub starts its cursors again and sends everything it holds, not only what it made (`sync_state.resend`, D059).
- **Clocks:** each round stores how far the hub's clock is from the cloud's; over two minutes, the owner's screen says so. Times are not corrected.
- **Offline:** the hub works as before and the log keeps what changed; rounds fail quietly (one log line) and resume by themselves.

### Conflict rules

What happens to changes made on both sides while apart (D053; PLAN 2.2). Rules are in `core/sync/merge.ts`; `db/src/sync.ts` applies them, and `sync-rules.ts` repairs, after the last page, what is only wrong together.

| Data                           | Rule                                                                                                                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Patient                        | Each field's later change wins (`field_times`, stamped by a trigger). Date of birth and its estimate go together, as do the two merge columns. Both values are in the audit log |
| Clinical entries               | Every entry from both sides is kept. Both may have added the same name; the doctor takes one off                                                                                |
| Handwriting                    | Both sides' strokes are kept; one rubbed out on either stays out                                                                                                                |
| Visit notes                    | A row a section, so sections written apart are all kept; of one section changed on both sides, the later. Both texts are in the audit log                                       |
| Prescriptions                  | The later of the whole prescription; lines are never mixed. Both are in the audit log                                                                                           |
| Consent                        | Both decisions are kept; a withdrawal stands unless an agreement was made knowing of it                                                                                         |
| Merges forming a ring          | The earliest merge in the ring is undone                                                                                                                                        |
| Opening periods                | Both sides' periods stay; of two that overlap, the one set later                                                                                                                |
| Last owner                     | A change that would leave no active owner is not taken; the owner stays, on both sides                                                                                          |
| One number hired on both sides | Held until a person changes one of the numbers                                                                                                                                  |
| Everything else                | The later change of the whole record wins                                                                                                                                       |

A repair is logged as made by the system. Within one server, saving a patient writes only the fields the person changed (`seen` in the request), and refuses a field someone else changed meanwhile.

Tokens are given and moved only on the hub, so the cloud only receives them.

Clinical entries are a ledger, so both sides' entries are kept: sync removes no allergy, and one added again on the other side stays listed. For records that do not exist yet: online bookings draw from the cloud's own quota (4.6); each issuing point numbers its own bills (7.x); stock and money are ledger rows (`appendOnly`), summed, with an alert on overselling (7.x, 10.x); signed documents are immutable versions (5.7).

A new clinic-owned table either syncs or says why not. To sync it: add it to `TABLES` in `db/src/sync.ts` (parents first), and in a migration add the `sync_log` trigger with the same key columns (see `0018`). A table two servers can both create a row of for one thing is keyed by that thing, not by `id`. A later migration that changes rows of a synced table fires the trigger: set `app.clinic_id` or ease the log's protection, as `0018` does.

## Device outbox and recent records

In `apps/web/src/device` (D054). IndexedDB database `clinickel`: `outbox` (entries to send), `notes` (visit notes the hub does not have yet, D073), `records` (patients recently shown), `views` (records shown while the hub was away), `meta` (who the records belong to).

| With the hub out of reach        | Behaviour                                                                                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Register a patient, edit details | Kept, shown as waiting on every screen, sent oldest first when the hub answers. The duplicate check is shown as "Not checked" and runs on the hub |
| Open or search patients          | The device's copies, marked with their age; only those recently shown                                                                             |
| Ask for a token                  | Kept and sent after any registration before it; no number is shown until the hub gives one                                                        |
| Photograph a page                | Straightened and checked on the device, kept and sent when the hub answers                                                                        |
| Type a visit note                | Kept and sent when the hub answers; a clash with a change made meanwhile is put to the doctor                                                     |
| Consent, merge, separate         | Not offered; consent reads "Not checked"                                                                                                          |
| Anything else                    | Not saved, and the banner says so                                                                                                                 |

Sending runs while someone is signed in and connected. A refused entry is resolved in the "Waiting to be sent" dialog. A new write that should work offline adds its path to `Entry` in `store.ts`, its wording to the dialog, and sends through the outbox when the request is unreachable.

## Boundaries (enforced by lint)

- Packages are imported only through their public entry.
- `core` imports no framework, database, adapter or UI code.

## Data model and sync

Tables: `clinics`, `branches`, `users`, `memberships`, `membership_branches`, `patients`, the sign-in tables above, `seed_runs`, `audit_log`, `outbox_events`, `idempotency_keys`, and for sync `sync_changes`, `sync_held`, `sync_state`, `sync_hubs`. Later phases extend them.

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
