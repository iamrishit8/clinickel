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

## D010 Postgres binaries driven by pg_ctl (2026-12-31)

The hub uses the `@embedded-postgres/*` binary packages (Postgres 18) and starts them with `pg_ctl` from `packages/db/src/embedded.ts`. Rejected: the `embedded-postgres` wrapper, which installs exit hooks that stop the database before the server has drained and change its exit code. The packages carry a `-beta` suffix on every release, including this stable Postgres version. PGlite is held at 0.5 for tests because 0.6 is Postgres 19.

## D011 Tenant isolation by restricted role and transaction setting (2026-12-31)

The application connects as `clinickel_app` (no superuser, no BYPASSRLS; the server refuses any other) and reaches data only through `withTenant`, which sets `app.clinic_id` for one transaction. Migrations call `app.protect_tenant_table` for each table. Rejected: filtering by `clinic_id` in queries alone, where one forgotten filter leaks data; a database per clinic, which the cloud could not run cheaply.

## D012 Staff belong to one clinic for now (2026-12-31, replaced by D037)

`staff_members` is clinic-owned. Phase 2.1 decides whether one sign-in spans clinics and adds users and memberships if so. Rejected: a global users table now, readable across tenants before sign-in exists.

## D013 Demo phone numbers start with 5 (2026-12-31)

Indian mobile numbers start with 6 to 9, so demo numbers cannot reach anyone. Sign-in validation in 2.2 must allow them in demo and test setups only.

## D014 The write pipeline lives in the server (2026-12-31)

`apps/server/src/pipeline` orchestrates; rules and `Permission` stay in `core`, table access in `db`. Commands need a transaction, which `core` may not know about. Rejected: a separate package with one user.

## D015 The database chains the audit log (2026-12-31)

A trigger numbers and hashes each clinic's entries, and the application role cannot update or delete them, so application code cannot forge or skip a link. Writers of one clinic take turns for the end of their transaction, which is negligible at clinic volumes. Rejected: hashing in TypeScript, which every writer would have to get right.

## D016 The outbox job is queued in the writing transaction (2026-12-31)

`outbox_events` is the clinic's own record; a pg-boss job holding only its IDs is inserted through the same transaction. Rejected: a relay that polls the table, which would need to read across clinics despite row-level security.

## D017 Each permission lists its own roles (2026-12-31)

Deny by default: a role not listed is refused, and the system only where marked. Phase 2.3 gathers them into the permission matrix. Rejected: a central table of actions that do not exist yet.

## D018 Browser tests run against a real hub with the internet cut off (2026-12-31)

Playwright starts the server with its embedded database, and a shared fixture blocks every other address, so a page that leans on an outside service fails at once. Chromium and WebKit cover the clinic's Windows, Android and iOS devices. Until screens exist the tests use the server's JSON routes; axe and screenshot comparison wait for 1.5. Rejected: a mocked server, which proves nothing about the hub; Chromium only, which would leave iPhone problems to the pilot.

## D019 Database tests are named `*.db.test.ts` (2026-12-31)

They form their own Vitest project with longer timeouts and can be run or skipped by name. They stay part of `pnpm check`. Browser tests stay outside it, to keep the pre-commit check quick and free of browser downloads.

## D020 A phase's CI is proven on Linux before the push (2026-12-31)

GitHub runs CI only after a push, and the runner pushes only when the phase is done, so "CI is green" cannot be seen first. The review runs both CI jobs from a clean clone in a Linux container instead, records that GitHub itself was not checked, and the next session checks the run. Rejected: a session pushing early, against D006; leaving the review open, which would stop the build.

## D021 The runner repairs `main` and waits for the remote (2026-12-31)

A phase that fails verification gets a repair session, at most three per phase, and then the run stops. An unreachable remote or failed push is retried every five minutes. Rejected: stopping at the first failure, which leaves an unattended build idle.

## D022 A pre-push hook protects published history (2026-12-31)

The permission rules match only commands that begin `git push --force` or `-f`. `.githooks/pre-push` refuses any push that rewrites or deletes a remote ref, however it is written.

## D023 Colours live in TypeScript and the CSS is generated (2026-12-31)

`tokens.ts` is the one source; the committed stylesheet is built from it and a test fails if they differ, so contrast is checked on the values that ship. Tailwind's palette is removed. Rejected: hand-written CSS variables, which tests would have to parse.

## D024 Additions to the planned palette (2026-12-31)

Lime on a light page is about 1.4:1, so the focus ring is ink in light and lime in dark. The planned border is too faint to outline an input, so controls use `border-strong`. Red, amber and blue state colours and three panel tints were chosen to pass AA. Rejected: lime focus in both themes, against WCAG 2.2.

## D025 All Indian-script fonts ship with the app (2026-12-31)

Self-hosted Noto (Fontsource) covers the scripts of the 22 scheduled languages, split by `unicode-range` so a device fetches only what it shows. Urdu uses Nastaliq. Rejected: Google's font service, which fails offline and tells an outsider who is using the clinic; system fonts, which differ per device.

## D026 Theme choice is stored on the device (2026-12-31)

It is kept in `localStorage`, keyed by user once users exist (2.1), and works with no network. Rejected for now: a database column, which would need sign-in and sync; it can be added if staff want the choice to follow them between devices.

## D027 Components are built on Base UI, with native form controls (2026-12-31)

Base UI supplies the behaviour of dialogs, menus, tabs and toasts (focus, keyboard, screen readers); the look is our tokens. Inputs, selects, checkboxes and radios are the browser's own, so phones show their usual pickers. A searchable picker, for medicines, comes with 5.3. Rejected: writing focus and keyboard handling ourselves; Radix with a second library for what it lacks; a styled pop-up select.

## D028 Overlays protect typed work and dialog buttons (2026-12-31)

A tap outside a dialog does not close it, and hidden tabs stay mounted, so input is not lost by accident. Warnings and errors stay until closed. Toasts sit at the top on phones, because at the bottom they covered the buttons of a dialog.

## D029 Charts are our own SVG (2026-12-31)

A bar and a line chart are drawn in `packages/ui`, with the arithmetic in `chart-scale.ts` under unit tests. That is all the planned screens need, adds nothing to an offline bundle, and keeps gaps, keyboard reading and the table view under our control. Series colours were checked for colour-blind separation and contrast in both themes. Rejected: Recharts and similar, large for two chart types; a canvas library, which screen readers cannot read. Revisit if 5.8's growth charts need more.

## D030 One component decides between loading, failed, empty and data (2026-12-31)

`DataView` takes a state that can only be one of these, so a screen cannot say "no records" or "no allergies" when the read failed or has not finished. A saved copy shown offline is labelled with its age. Tables are not sortable or paged yet: the first screen that needs it adds that.

## D031 The hub serves the app, and a service worker of our own keeps it (2026-12-31)

The server serves `apps/web/dist`. A small worker, filled with the build's file list by a Vite plugin, precaches the app and fonts (about 2.6 MB) and never stores an API answer, so no patient data lands in it. A new version takes over only when the app is closed. Browsers allow workers only on HTTPS or the same computer, so other devices get offline opening with the hub certificate (3.1). Rejected: Workbox and vite-plugin-pwa, more than one precache list needs.

## D032 Addresses are hash-based, with no router library (2026-12-31)

`#/queue` works from any server and from the offline copy, and a list of sections needs no more. Revisit when records need their own addresses with parameters.

## D033 A role preview stands in for sign-in (2026-12-31)

Replaced by real sign-in in 2.2 (D040-D042). Until then the role is picked under "Display and role" and saved on the device. Navigation per role is in `core`, decides only what is shown, and grants nothing: the server authorises every action. Only doctors see consultations. 2.3 may refine the lists.

## D034 The connection indicator reports only what it checked (2026-12-31)

It asks `/health/ready` every 10 seconds and on waking, and takes only a well-formed answer as connected, so a Wi-Fi sign-in page does not count. It does not claim the internet works, or that unsent changes are queued, until those exist.

## D035 The gallery is part of the app; pictures are compared on the build machine (2026-12-31)

The gallery is a page of the web app at `#/gallery`, in its own file that the service worker also keeps, so the browser tests check exactly what ships. It holds only made-up data. Visual tests use Playwright's own screenshot comparison, with pictures for macOS only, since each system draws text differently; CI skips them and still runs the accessibility checks. The runner runs them on the build machine before each push. Rejected: Storybook, a second build to keep working; a hosted screenshot service, which needs an account and sends pictures out.

Two axe findings are set aside in the tests: Base UI's invisible focus markers, which cannot be landed on, and the landmark rule (best practice, not WCAG) for an open menu.

## D036 Interface text is our own typed catalogues (2026-12-31)

`packages/i18n` holds one TypeScript object per language, with the English one as the type of the rest, so a missing or misspelt sentence fails the type check. Sentences with values are functions; counts use the browser's `Intl.PluralRules`. All languages are in the app, so switching works offline. The choice is saved on the device, like the theme (D026), and until one is made the device's language decides. Rejected: i18next and react-intl, which add a message syntax and code for loading and fallback that two bundled languages do not need. Revisit if catalogues grow large or outside translators need a file format.

The Hindi interface text has not been reviewed by a native speaker; that review is needed before a clinic uses it. It is separate from the medical phrase bank for patients (PLAN 6 and 8.4), which stays off until reviewed.

## D037 One sign-in per phone number, one membership per clinic (2026-12-31)

`users` holds only the mobile number that signs in, and is the one table shared by all clinics. Everything a clinic knows about a person (name, roles, registration number, branches, active) is in its own `memberships` row, so no clinic can change what another sees. The application can read a user only when the current clinic has them as staff, and cannot insert, change or delete one: `app.user_id_for_phone` finds or makes the row and returns the ID alone, so nothing is learnt about other clinics. A new number for a member moves the membership to that number's user. Rejected: separate accounts per clinic, since doctors often sit at two clinics and sign-in starts from a phone number before a clinic is known; a name on the shared row.

## D038 A membership can hold several roles (2026-12-31)

Owners of small clinics usually see patients too, so `roles` is a list and a person may do what any of their roles may. A doctor must have a registration number, which prescriptions print. A member works at all branches, including later ones, or at a named list; an empty list never means all. Rejected: one role, which would hide consultations from an owner-doctor; one membership per role, which splits one person's audit trail.

## D039 Sign-in comes before identity screens and routes (2026-12-31)

2.1 delivers the tables, rules, input schemas (`contracts`) and audited commands and queries, with no HTTP route and no screen: without a session there is no trustworthy `Actor`. 2.2 adds routes with the session, and the screens for clinic, branches and staff come with the setup wizard (2.7). Nothing is deleted: staff are deactivated and branches closed, because records point to them, and a clinic always keeps one active owner and one open branch.

## D040 Server-side sessions in cookies (2026-12-31)

A session is a row in the clinic's own tables, named by a random token in an `HttpOnly`, `SameSite=Strict` cookie (`<clinic ID>.<secret>`); only the token's hash is stored. Signing out, deactivation and remote sign-out take effect on the next request. It ends after 12 hours unused or 30 days, and a device has one session at a time. The clinic ID in the cookie only chooses where to look; the secret must be found there. Rejected: signed tokens (JWT), which cannot be withdrawn without a list that amounts to a session table.

## D041 A code by text registers a device; a PIN switches people on it (2026-12-31)

A 6-digit code proves a number. It lasts 5 minutes, allows 5 guesses, and a number gets one per 30 seconds and 5 per hour. Only staff numbers are sent one, so the service cannot be used to text strangers, and the answer is the same either way. The browser then holds a device secret, and each person who has proved their number on it can return with a 4 to 6 digit PIN for 90 days, on a hub with the internet down. Five wrong PINs lock it until a new code. A PIN session cannot set a PIN or add an authenticator. Deactivating someone or changing their number removes their PIN access everywhere; signing a device out removes it for everyone there. Rejected: passwords, which shared front-desk computers invite people to share; a PIN that works on any device, which is guessable from anywhere.

## D042 The owner's second factor is an authenticator app (2026-12-31)

TOTP (RFC 6238) works with no internet, needs no account and no cost per use. Until it is entered in a session, and again 12 hours later, the owner role is not in the `Actor`: the person keeps their other roles. It is added only from a session started by a code. Another owner can reset it; nobody can reset their own. Rejected: a second text message, which is the same factor again and needs the internet; passkeys, which need HTTPS that the hub lacks until 3.1 and are worth revisiting then. No recovery codes yet, so a clinic's only owner who loses their authenticator needs the database fixed by hand (RUNBOOK). Revisit before the pilot.

## D043 One permission matrix; clinical notes are for doctors only (2026-12-31)

Each module declares its permissions in `core`, `ALL_PERMISSIONS` gathers them, and a test compares the table in SECURITY.md with the code. Routes are tested over HTTP with one person per role, and an unlisted route fails. A package that adds actions adds its permissions then; only the clinical-note pair is declared ahead of its screens, so that the rule is fixed before anything holds notes. The owner does not read clinical notes unless also a doctor: running a clinic is not a reason to read them. Owner screens stay in the navigation before the second factor and show as locked, so an owner can find them and learns what to do. Rejected: roles or permissions that each clinic edits, which no small clinic asked for and every safety test would have to allow for; row-level security by role in the database, which would repeat the rules in SQL for one application that already checks every request.

## D044 The activity log is for the owner, hides what their role may not read, and checks itself on request (2026-12-31)

- **Who:** `audit.read` is the owner's alone, behind the second factor. Recorded values are shown per kind of record (`core/audit.ts`): clinical notes only to an owner who is also a doctor, and a kind nobody has listed to no one. Alternative: show the owner everything, which would undo D043.
- **Views:** showing a patient's name or values in the log is itself recorded as `audit.read` against that patient. Looking at entries about the clinic and its staff is not recorded.
- **Views and changes** are told apart by the action's verb: `read`, `list` and `search` look, everything else changes. A test holds queries and commands to it.
- **Tamper check:** a button, not part of each page, because it rehashes every entry. Until pressed the screen says "not checked", and a pass states what it cannot see (D015).
- **Refused requests** are not in the audit log: nothing was seen or changed, a locked owner's screens cause them routinely, and anyone signed in could flood the chain. They appear in the server's request log without the person. Revisit in 15.1.
- **Offline:** read live from the hub, so it works with no internet. Nothing of it is stored on a device. With the hub out of reach, entries already on screen stay, marked as loaded earlier.

## D045 A merge links records and moves nothing (2026-12-31)

The second record gets `merged_into_id`; its rows stay where they are, and reading a person means reading every record in the group. So signed records are never rewritten, the audit history stays true, and a wrong merge is undone by clearing one field, including a merge made on top of an earlier one. Nothing is copied into the record kept: staff choose which to keep and edit it. Only doctors and owners merge or separate. Rejected: moving everything to one record and deleting the other, which cannot be undone and would rewrite clinical records.

## D046 Duplicates are suggested by rules, and only a person decides (2026-12-31)

A shared number alone is never a duplicate, because families share one. The given name must agree (with common Indian spellings in English letters folded together, initials, and one letter's difference in longer words); a different sex, or birth dates that disagree in more than one part, rule it out. A likely duplicate must be answered before a second record is made, and the server enforces it. With another number, only the exact name and date of birth are mentioned. A patient who knows only their age gets an estimated date of birth, marked as such and compared by year. Known limits: a name in Devanagari does not match the same name in English letters (merge by hand), and brothers with names one letter apart may be mentioned as possibly the same. Rejected: a similarity score, whose threshold nobody at a desk can understand, and phonetic codes made for English names.

## D047 Consent is a ledger per purpose, and only "given" permits anything (2026-12-31)

- **Purposes:** records and treatment; messages; sharing records; news and offers. Separate, so refusing one does not refuse the rest. Video consultation consent is per visit and comes in 8.9.
- **Ledger:** each agreement and withdrawal is a row that cannot be updated or deleted, and the latest across merged records wins, so a wrong merge undoes cleanly. Rejected: a status column, which loses what was agreed, when and how.
- **Language and wording:** the language spoken and the wording shown (version and language) are kept separately. Wording exists in English and Hindi; for other languages the screen says there is none and staff explain from the English. Rejected: machine translation of legal wording.
- **Children:** under 18 a parent or lawful guardian decides; an adult may have only a legal guardian decide. A guardian's consent for a child, or a child's own after a corrected birth date, becomes `renew`. Consent cannot be given with no age recorded; it can always be withdrawn.
- **Not required to register:** care must not wait for a form, so consent is shown as "Not recorded" rather than blocking. Later features that send or share must refuse without it.
- **Limits to check with a lawyer before real use:** the guardian's identity is not verified (the DPDP Rules ask for verifiable consent, with exemptions for health care), and the notice wording is a draft.
- **Offline:** decided on the hub. For 3.3: when hub and cloud hold conflicting decisions made apart, a withdrawal should win, since clocks may be wrong.

## D048 Setup is a set of steps over ordinary records, for a clinic that already exists (2026-12-31)

- **Steps:** clinic, hours, doctors, fees, letterhead. Each saves on its own and can be reopened, so there is no half-finished wizard state to lose or sync. Alternative: one form submitted at the end, which loses everything on an outage.
- **Fees:** per doctor: consultation, follow-up, and the follow-up window. Priced services and GST are 7.1. Money is whole paise.
- **Hours:** per branch, several periods a day. Holidays and each doctor's own hours are 4.1.
- **Logo:** in the database as a small data address (up to about 150 KB), because the hub has no file store yet and a letterhead must print offline.
- **Creating the clinic** is not a screen: `clinic.create` stays with the system, because an open "first run" page on a hub would let whoever reaches it first own the clinic. Packaging (3.5) or go-live (16.1) needs a guarded way to run it.
- **Offline:** on the hub only; nothing is queued on a device.

## D049 Only work keeps a session alive (2026-12-31)

The app asks `/api/auth/session` every 30 seconds so that a remote sign-out reaches the device. That call no longer counts as use: a session ends after 12 hours with no other request, so a shared computer left open overnight asks for sign-in again. The device is still marked as seen. Rejected: tracking clicks and keys in the browser, which the server could not trust, and a shorter idle limit, which would interrupt a long clinic day before real use shows it is needed.

## D050 Each hub is its own certificate authority (2026-12-31)

- **Why:** installing the app and using the camera need HTTPS, and the clinic may have no internet. Each hub makes an authority on first start; a device trusts it once. Rejected: a public certificate for a domain pointing at the hub's local address (needs a domain, internet to renew, and some routers block such names); one authority shipped to all clinics (one stolen key would expose every clinic).
- **Limits on the authority:** name constraints allow only `.local`, `localhost` and private IPv4 ranges, and it is for web servers only, so a stolen key cannot pose as a public site. No IPv6 yet.
- **Server certificate:** 397 days, reissued when the computer's addresses change or within 30 days of expiry, checked every minute and applied without a restart. The authority lasts 10 years.
- **Plain HTTP** stays for setting a device up: the app's files, the certificate and health. `/api` is refused to other devices without HTTPS; the hub computer may use `localhost`. Whoever controls the Wi-Fi could swap the page and certificate during setup, so staff compare the fingerprint with the hub's screen.
- **Name:** the computer's own `<name>.local`, which Windows and macOS announce themselves. Rejected for now: an mDNS responder of our own.
- **Where:** `apps/server/src/hub`, not `apps/hub`, because the running server needs it. Certificates are made with `@peculiar/x509`, since a clinic's Windows PC has no OpenSSL.
- **Offline:** all of it is made and served by the hub. The setup screen is part of the app, so its checks work from the offline copy; only the addresses and fingerprint need the hub.

## D051 The change log holds which records changed, not what they held (2026-12-31)

- **Log:** one row per record in `sync_changes`, written by database triggers, with a number, the time of the change and whether it was made here. The record is read when sent. So no write can forget to log, a long outage costs no more space than the data, and sending twice is harmless. Rejected: a log of every change with its contents (grows without limit, and the history is already the audit log); finding changes by `updated_at` (misses removals, and depends on clocks).
- **Order:** numbered under a per-clinic lock taken as the transaction commits, so a reader never passes a number that commits later.
- **Direction:** the hub does everything: it pulls, then pushes what was made there. The cloud only answers, so a hub needs no open port on the internet.
- **Two changes to one record:** the later one wins, whole record, until 3.3. A local edit is always later than the version it was made over, even if the clocks disagree.
- **A change that breaks a constraint** (one number hired on both sides) is set aside in `sync_held`, tried again later and counted; it never stops the rest. 3.3 decides these.
- **Not synced:** devices, sessions, PINs, authenticator secrets, outbox, idempotency keys. Secrets stay on the server where they were made, so an owner adds an authenticator on the hub and on the cloud separately. Received changes raise no outbox events.
- **Hub key:** `<clinic ID>.<256 random bits>`, made where the owner is; the cloud is sent only the hash, so the secret is never in its database or its saved results. Rejected: a key returned by the cloud, which the idempotency store would keep.
- **Versions:** hub and cloud exchange records only with the same migration count, so no column is silently dropped. The hub carries on alone until updated.
- **Where:** storage in `packages/db/src/sync.ts`, the exchange in `apps/server/src/sync`. No `packages/sync` yet: there is nothing to share with the browser until 3.4.
- **Audit log:** synced separately (D052), because each database chains its own entries.

## D052 Each server's audit entries keep their own chain (2026-12-31)

- **Chains:** every database has an ID (`app.server_id()`, chosen by the migration). An entry carries it as `origin`, and is numbered and hashed after the previous entry of the same origin. Rejected: re-chaining received entries locally, which would replace the origin's evidence with the receiver's say-so.
- **Copying:** entries travel as the database's JSON text and are stored unchanged, matched by ID, so each still matches its hash and a repeat adds nothing. The hub trusts the cloud's whole log; the cloud takes nothing from a hub in the cloud's own chain.
- **Conflicting numbers** (a restored database writing again under its old ID) are both kept, and the tamper check reports them: losing an entry is worse than a warning. So `(origin, seq)` is not unique.
- **Order:** the viewer sorts by when each thing happened by its origin's clock, so entries synced late appear where they belong. A page is continued from an entry's ID.
- **Order of a round:** records first, then the log, in separate transactions, so that the log's lock is never taken before the change log's. A round cut between them leaves a record without its entry until the next.
- **Not covered:** the tamper check does not compare one server's copy with another's (15.6).

## D053 Conflict rules between hub and cloud (2026-12-31)

- **Patient fields:** a trigger stamps each changed field's time into `patients.field_times`, in microseconds, always later than the value it replaced. Sync takes each field from the later side, so the row's own change time no longer decides. Rejected: working it out from the audit log, which arrives after the records; a table of field times, which would need syncing itself.
- **Consent:** an agreement lists the withdrawals known where it was recorded, and a withdrawal stands until one lists it. Order by clock cannot tell "agreed again" from "had not heard of the withdrawal". Agreements recorded before this have no list and answer what came before them by time. So merging two records now asks again where either had withdrawn and no agreement had seen it.
- **Repairs:** merge rings and overlapping hours are each valid on their own side, so they are repaired after the last page, the same way from either side.
- **Hours:** period by period, not a week as a whole: keeping a week together needs sync to treat many rows as one record, for a rare case the owner can see and correct.
- **Last owner:** the clinic is never left without one, even though that overrules an owner's removal.
- **One number hired twice:** not decided by software. The two records may be different people, or hold different roles; both stay held until a number is changed. 3.6 shows this to the owner.
- **Stale forms:** an update carries the record as the person saw it. Only their changes are written; the same field changed by someone else is refused rather than overwritten.
- **Later:** rules for allergies, tokens, bills, stock and signed documents are for the packages that make those records.

## D054 Device outbox and recent records (2026-12-31)

- **What queues:** registering a patient and changing their details. Merging, consent, setup and sign-in need the hub: each is rare, or unsafe to decide without seeing the current state.
- **One key:** an entry that may already have reached the hub keeps its idempotency key and exact body. Only "this is a different person" makes a new request.
- **Whose:** an entry is sent only while its maker is signed in, and carries `x-clinickel-staff`, which the hub checks, so another tab's sign-in cannot take it over. It survives sign-out.
- **Refusals** are kept until a person retries or throws them away. A fault in the hub leaves an entry waiting; a later entry may then pass it, and the field checks of D053 refuse rather than overwrite.
- **Kept records:** only what the hub showed this person, at most 200 for 72 hours, removed when they sign out or their roles change. 72 hours so that a Monday outage still shows Friday's patients.
- **Not encrypted:** any key would sit beside the data. The device's screen lock is the protection; revisit in 15.1.
- **Views offline** are sent later and logged as `patient.read` with the device's time.
- **IDs:** the hub still names new patients, so one registered offline cannot be opened until sent. A device-made ID can be added when something must hang off it (4.3).
- **Dexie** for IndexedDB (PLAN 2.3).

## D055 A hub release is a bundled, self-contained folder (2026-12-31)

- **What:** esbuild makes the server and tools one file each; beside them the migrations, web app, the platform's Postgres and the Node that runs them. A plain script installs it.
- **Why:** it can be copied, unpacked and swapped with nothing to fetch. Node runs TypeScript directly only outside `node_modules`, and pnpm's links do not survive being moved on Windows.
- **Rejected:** installing packages on the clinic computer (needs internet and a registry at each update); a graphical installer (signing accounts, a tool per platform; revisit after the pilot); Docker.
- Built per platform on that platform. About 330 MB unpacked, mostly Postgres and Node.

## D056 An update is tried out of reach, and undone by putting the database back (2026-12-31)

- A supervisor, not the server, updates: something must outlive the thing being replaced. It does not update itself.
- The database is stopped and copied, then the new release starts on a random port on this computer only, with sync and backups off. It must report ready and stay up. Failing that, the copy goes back. Nobody could write during the trial, so nothing is lost and no down-migrations are needed.
- A version that fails is not tried again on that hub. An interrupted trial (power, shutdown) is.
- **No rollback after the trial:** by then records have been entered, and putting the copy back would lose them.
- Applied between 02:00 and 05:00 or at start. Signed manifests (Ed25519), forwards only.
- **Later:** background jobs must not contact anyone during a trial (8.x), or a rolled-back job would send again.

## D057 Backups are rows read over SQL, encrypted with a recovery code (2026-12-31)

- The bundled Postgres has no `pg_dump`. Every table is read in one repeatable-read transaction, each row in Postgres' own text form, while the server runs.
- Restore migrates a fresh database to the backup's version, loads with triggers off, then migrates on. So a newer release reads an older backup, and the database gets a new server ID as D052 requires.
- The job queue is not copied; waiting outbox events are queued again. Sessions are not restored.
- **Key:** random, shown once, so no weak passphrase. Rejected: a passphrase (guessable); a public key with the private half only on paper (no gain while the hub holds the data in clear).
- **Rejected:** copying the data directory (needs the database stopped, ties the backup to one platform); Postgres' low-level backup API (easy to get subtly wrong).
- Daily, 14 kept, so up to a day can be lost on a hub without cloud sync. Point-in-time restore is 15.4.

## D058 A device is paired by a code holding only an address; hub health is read on request (2027-01-01)

- **QR:** the hub's `#/connect` address, over HTTP, since the device does not trust the certificate yet. Numbers before the `.local` name (old Android cannot look it up); the owner can pick another.
- **Rejected:** a one-time sign-in token in the code (a second way in, to be guarded and expired, to save typing a number once); the fingerprint in the address (the new device would be checking a value that arrived over the same unproven path: a person compares it with the owner's screen instead).
- **One screen**, "Hub and devices", owner only. The device list also stays in the account dialog for everyone.
- **Warnings:** backup older than two days, not copied or kept in one place; no sync for an hour; a failed update; under 5 GB free; changes held. No alerts are sent: the owner sees them when looking (messages come with 8.x).
- **Read when asked**, not polled; the screen says when it was read.
- **Hub key** is made in the owner's browser and only its hash sent.
- **`qrcode-generator`** (no dependencies) to draw, **`jsqr`** in tests to read it back.

## D059 A hub notices a restored cloud, and reports a wrong clock (2027-01-01)

- **Restored cloud:** a backup numbers new changes from where it stopped, below the hub's cursor, so they would be skipped for ever. The pull answer carries the server ID and the end of both logs. On a new ID, or a shorter log, the hub reads from the start and sends all it holds; applying is safe to repeat and the later change still wins.
- **Why the hub:** it is the other copy, so recovery needs nothing by hand beyond the new server ID that D052 already asks for.
- **Limit:** a restore without a new ID that has since grown past the hub's cursor is not noticed. Rejected: comparing every record each round (cost grows with the clinic); a marker kept outside the database (one more thing to restore correctly).
- **Wrong clock:** measured each round against the cloud and shown to the owner above two minutes. Nothing is blocked or rewritten: stopping work would be worse than a stamp that is wrong, and corrected times would no longer match on the two sides. A change made over a value still beats it whatever the clocks say (D053). A hub without cloud sync has nothing to compare with, and is not checked.
- **Late copies:** a change held back is no longer replaced by an older copy of the same record.
- **Lost connections** to Postgres are now reported on every connection, not only idle ones: one dropped during a write ended the server process.

## D060 The hub's database is protected by the computer's disk encryption (2027-01-01)

- **Choice:** PLAN 2.4 asks for the hub database to be encrypted at rest. The operating system does it (FileVault, BitLocker, LUKS), turned on at setup as RUNBOOK says. Backups are encrypted by Clinickel (D057).
- **Why:** the embedded Postgres has no encryption of its own, and a key that lets the hub start unattended would sit on the same disk as the data.
- **Limit:** nothing checks that it is on, and it protects a computer that is switched off, not one that is running. 15.1 to revisit: report it in hub health.

## D061 A doctor's week is one record; quotas are counts, not particular slots (2027-01-01)

- **One row per doctor and branch** holds the week. It is saved, synced and conflict-resolved as a whole, so two sides cannot leave overlapping sessions that need repair. Rejected: a row per session (needs the repair opening hours have).
- **Slots are worked out, never stored.** A booking is to keep its date, time, doctor and branch, not a session's ID, so that changing a week does not orphan it.
- **Walk-in places** are a number held back from booking ahead; **online** is the most patients may book themselves; the desk may book any place not held. Rejected: marking particular slots (more to set up, and wasted when the wrong kind of patient comes).
- **Holidays** are date ranges. Changing one day's hours, or working on a holiday, is not offered yet.
- **Who:** the owner sets weeks; the owner and reception add and cancel holidays; all staff see them.
- **Limits:** sessions are not held to the branch's opening hours. Hub and cloud saving the same doctor at two branches apart could overlap them until either is saved again.

## D062 Appointments are booked only through the hub; clashes are listed, not prevented (2027-01-01)

- **Choice:** booking, moving, cancelling and marking need the hub (or the cloud). A device that cannot reach it queues nothing and shows no slot as free. Rejected: a device outbox for bookings, which would promise a caller a time nobody had checked.
- **No database constraint on a slot:** hub and cloud apart may fill the same one, and neither booking may be refused when they meet. Both are listed under To move, as are bookings under a new holiday or a changed week. Nothing is moved or cancelled automatically.
- **One booking a day per patient with each doctor.**
- **Attendance:** only not coming is recorded, by hand, once the time has come. "Attended" comes with the queue (4.3).
- **Limits:** 180 days ahead; no booking of a slot already begun; two sides apart can also take more places than a session offers in different slots (using walk-in places), which is not flagged. Patients are not told of a change until messages exist (phase 8). Online booking is 4.6.
- **Who:** owner, doctor and receptionist.

## D063 The hub alone gives tokens, one series per doctor per day (2027-01-01)

- **Choice:** numbers start at 1 for each doctor, branch and day. Only a database with no hub registered gives or moves them: the hub's own, or the cloud for a clinic without a hub. The cloud of a clinic with a hub only shows them.
- **Restored hub:** a device sends the highest number it has been shown today, and the next one goes past it, so a hub restored from a backup does not repeat a number still in a patient's hand. Rejected: a jump in numbering after each restore (a new hub filled from the cloud would not know it was restored).
- **No database constraint on a number,** as for slots: two records must both survive meeting. A repeat is shown.
- **Device out of reach:** the request is queued, unlike a booking (D062), because the patient is standing there and the request promises nothing; the number waits for the hub. Registration takes an ID made on the device so the two can be queued together. Moves are not queued: the queue on screen is old by then.
- **Limits:** if the hub loses records and every device that saw the last numbers has also lost them, numbers repeat; the lost visits themselves are gone. Removing the last hub lets the cloud give tokens without knowing what that hub had not sent. Order is the token number; patients queued offline are numbered when sent, not when they arrived.

## D064 What the queue records (2027-01-01)

- **Vitals is a stage only.** Readings are entered in 5.8. It can be skipped.
- **Attended:** a booked patient given a token is `attended`; walk-ins and booked patients share one series in order of arrival, with the booked time shown. Nobody is moved up automatically (4.4).
- **Walk-in tokens are not limited.** The walk-in quota only holds places back from booking ahead. Nobody is turned away by the software; a holiday does stop tokens.
- **One open token per patient with each doctor;** another after being seen is allowed.
- **Who:** owner, doctor and receptionist. There is no nurse role yet.
- **Live:** the screen asks every 5 seconds rather than holding a connection open. So that this does not flood the activity log, each person's view of each patient is logged once an hour.

## D065 Priority is a suggested order, with the elderly limited to every other call (2027-01-01)

- **Elderly:** 60 or over (India's senior citizen age), marked by the hub at check-in from the date of birth, estimated ones included. The age is the recorded reason. Staff may mark or unmark anyone. Rejected: marking by hand only (depends on who is at the desk).
- **Emergency:** only a person marks it, and must write why. No limit on how many go first.
- **Fairness:** after an elderly patient goes ahead of someone who came earlier, the next call (emergencies aside) is whoever came first. So others are never passed twice in a row by age. Rejected: one in three (weaker priority than a clinic would expect); a cap per waiting patient (harder to explain at the desk).
- **Every change by hand needs a reason** of 3 to 200 characters, kept on the token and in the audit log. Free text, as a fixed list would need a clinic's own wording.
- **Not enforced:** the order is shown, and staff may still call anyone. A doctor's judgement and a patient away at vitals must not be blocked by software.
- **Limits:** an emergency cannot be given with a token request that waits on the device; priority needs the hub. The mark is not recalculated if the date of birth is corrected after check-in, and does not reach a patient already with the doctor. Who may: owner, doctor, receptionist.

## D066 Waits are a range from the doctor's recent consultations, or nothing (2027-01-01)

- **Pace:** the minutes from calling a patient to calling the next one, where the next had already arrived and the gap was 10 minutes or less; otherwise to Done. Under 1 or over 60 minutes is left out. Today's alone once there are 5; until then topped up to at most 30 from the same doctor and branch in the last 30 days. Rejected: the booked slot length (what was planned, not what happens).
- **Range:** the quarter and three-quarter points of those samples, times the people ahead in the order of calling, plus what is left of the current consultation. Minutes from now, rounded outwards to 5, never a single figure. Rejected: an average with a margin (one long case moves it).
- **No figure** before the doctor's first call of the day, when nobody has been called or finished for 30 minutes (or one consultation has run over 60), or under 5 samples. The screen says which. Rejected: counting from the session's start time (the software does not know the doctor is in).
- **Only where tokens are given,** and only on a queue just read: the cloud's copy of a hub clinic and a screen that has lost the hub show no wait.
- **Limits:** emergencies and the elderly arriving later lengthen it; the range does not allow for that. Patients booked but not arrived are not counted. A doctor who has stepped out is not noticed for 30 minutes.

## D067 Public pages are served by the cloud, and a phone code guards booking (2027-01-01)

- **Where:** `/api/public` is served by the cloud. A hub serves it only with demo data, standing in for the cloud: a patient's phone cannot trust a hub's certificate or reach it from outside. The door's code points to the cloud a hub syncs with; a hub with no cloud says there is no page.
- **Same web app, second page** (`visit.html`). Rejected: the Astro site in PLAN 3 now; it arrives with the marketing site (13.x), and this needs none of its search features.
- **Opting in:** a session's online places (D061). None anywhere means no online booking and no messages sent.
- **Proof of number:** a code by text, then a signed proof good for 15 minutes. Codes share sign-in's per-number limits but hash differently, so neither works as the other; each clinic's page sends at most 200 an hour. At most 4 upcoming online bookings per number, 14 days ahead.
- **Who it is for:** a likely match under the number (D045's rules) is reused, else registered with an estimated date of birth. The page never says which, or lists the family. Consent for care is recorded as agreed `online`, for a new record or one with none on file; a withdrawal is left for the desk. Under 18 needs a parent or guardian.
- **Links:** a booking's or token's own ID is its link, with no new column or secret to sync. It is hard to guess and shows no name, phone or priority. Rejected: looking a token up by phone number (anyone knowing a number could follow its owner).
- **Waits on the cloud** (widens D066): shown while a hub has been in touch within a minute, so at most a sync round old. Otherwise the page says how old its copy is and gives no order or wait.
- **Offline:** nothing is queued on the patient's phone, as with D062. A booking not answered says so and is safe to press again. A token page keeps the number, dated, and drops the order and wait. A page cannot be opened afresh with no internet.
- **Limits:** a patient cannot move or cancel online; no confirmation or link is sent to them (phase 8); reads have no rate limit (15.1); the proof's key is per server process, so a cloud of several instances needs a shared one; the page loads the staff app's shared code, about 215 kB of script compressed (15.2).

## D068 The waiting-room screen holds its own secret and speaks with the device's voices (2027-01-01)

- **Not a sign-in.** A screen reads one branch's board with a secret made on the display device; the server keeps only its hash. Rejected: a staff member left signed in (anyone with the remote reaches patient records, and sessions end after 12 idle hours); a long address to type on a TV.
- **Set up on the device that shows it**, from the queue screen: this device (signs the person out) or a new window for a second display. Who may turn screens on and off: owner, doctor, receptionist.
- **Names:** first name and the initial of one other ("Sunita S."), with titles and relatives' names dropped; "Baby of …" shows no name. A screen can show numbers only. Never priority, phone or full name. Rejected: initials only (two people in a room often share them).
- **Spoken:** token number and the doctor's name, never the patient's, on a call to the doctor or to vitals. Hindi then English by default, or one of the two. Other languages wait for reviewed phrases (PLAN 5.5).
- **Voices:** the browser's own speech, preferring voices on the device. Rejected for now: a cloud voice (fails with no internet) and recorded clips (needs a speaker per language; doctors' names vary).
- **No backlog:** calls older than 2 minutes, or made before the screen opened or its sound was turned on, are not spoken.
- **Offline:** the screen needs only the hub. Without it the last queue stays with its time and no waits; one from an earlier day is taken down. A copy that only follows a hub serves no screen.
- **Not logged as viewing records:** a display asks every few seconds and shows only what the room is told. Turning a screen on or off is logged.
- **Not synced:** a screen belongs to the server it was set up on, like a signed-in device. Restoring an older backup can turn a removed screen back on, or forget a new one.

## D069 A person says a doctor is late; texts are queued, expire, and need consent (2027-01-01)

- **Who decides:** the desk, a doctor or the owner, choosing 15 to 120 minutes for one session. The screen only suggests it, when a session began 15 minutes ago and nobody has been called. Rejected: sending automatically (the software does not know the doctor is in, and a wrong text cannot be taken back).
- **Who is affected:** those booked in the session and not arrived, and those holding a token still marked waiting (they may have stepped out). Token holders belong to the session going on or next. People at vitals or with the doctor are not told.
- **Consent:** only with `messages` consent `given`, asked again when the text is about to go. Everyone else is listed with their number for the desk to phone. Rejected: treating a delay as part of care (the purpose exists for exactly this).
- **Words:** fixed English or Hindi by the patient's language. No patient name, as a family may share the phone; never "come later", as the doctor may catch up.
- **A newer figure** replaces whatever has not gone. The same figure again reaches only those not yet told. "On time again" goes only to those who heard of a delay, by text or from the desk's call list.
- **Offline:** the alert is saved on the hub; texts wait and are retried every 30 seconds. A booked patient's text is dropped after their time (or 15 minutes, if later), a token holder's after 30 minutes, and then listed to phone. A device out of reach of the hub sends and queues nothing.
- **Sent means handed to the message service,** not read or delivered. A server stopped between sending and recording sends that text twice.
- **Sent by the hub** (or the cloud for a clinic without one), like tokens (D063), and not synced: the audit log carries what happened to the cloud.
- **Limits:** the public token page, the TV and the wait ranges do not show a delay. People booked after an alert are not told by it. A clinic whose patients have not agreed to messages gets only a call list; online booking asks only for consent for care until opting in is built (8.2).

## D070 The desk's day is its start page; token slips print from the browser (2027-01-01)

- **Day view:** Today for anyone with the receptionist role. Owners and doctors without it keep their start page for their own work; an owner who runs the desk takes the role too. Built from the queue's read, so no new permission, audit entry or endpoint.
- **Slip:** clinic, branch, number, short name (as on the TV, D068), doctor, date and time, booked time, a note that urgent and elderly patients may go first, and the token's own code (D067) where patients can reach it. Never priority or phone, as slips get dropped. In the patient's language, English where there is no catalogue for it.
- **Printing:** the browser's print dialog, on a button press. Rejected: printing by itself on each token (a dialog in the way where there is no printer) and driving a thermal printer directly (needs a local service per model).
- **Offline:** slips are drawn on the device. A number already on screen prints with the hub away; a request still waiting has no number and cannot be printed.

## D071 Phase 4's exit test runs at the hub's routes (2027-01-01)

The 80-patient day is a database test (`faults/busy-day.db.test.ts`) that drives the hub's HTTP routes with two desks and repeats the outbox's rules itself: same key, oldest first. Rejected: 80 arrivals through real browsers, which is slow and would add little to the outbox's own tests and the screen tests. So it does not prove the browser, a real network or a real hub computer; those wait for go live (16.1).

## D072 The patient summary is the doctor's own ledger of free text (2027-01-01)

- **Who:** doctors only, under the existing `clinical_note` permissions. Rejected: letting the desk see or enter allergies, which would widen who reads clinical facts; vitals and intake entry can revisit it (5.8).
- **Ledger:** entries are added and ended, never edited or removed, and both sides of a sync are kept. A correction is taking one off and adding it again.
- **Allergies:** "Not recorded" until a doctor lists one or says none are known. That statement lapses when an allergy is later added or taken off.
- **Free text:** the medicine catalogue is 5.3, so names are typed. 5.6 must treat a typed name it cannot match as "Not checked".
- **Place:** the top of the patient's page, which the queue's names already open. The Consultations screen waits for visit notes (5.2).
- **Offline:** nothing clinical is stored on devices. The hub is on the clinic's network, so internet loss changes nothing; with the hub out of reach the screen says "Not checked". Rejected: caching summaries on devices, which puts allergy and medicine lists on phones and can show a stale list as current.

## D073 Visit notes save as typed, and wait on the device until the hub has them (2027-01-01)

- **Shape:** one row a section, keyed by patient, doctor and date. Two servers writing apart meet section by section without new merge machinery. One note for each doctor and date: a second visit the same day continues it. Not tied to a token, as a doctor may write about someone who never took one.
- **Whose:** doctors read every note of the patient and write only their own.
- **Draft, not signed:** editable on its date and the next (for one finished or sent late), read only after. Signing and versions are 5.7. Every save is in the audit log with the text before and after.
- **No lost updates:** a save carries what was seen, as patient edits do (D053). A clash is refused whole and the doctor picks; sections they never touched keep the saved text.
- **On the device:** unsent text is stored in IndexedDB, unencrypted, and removed when the hub has it. This narrows D072's "nothing clinical on devices" to nothing the hub already holds. Rejected: memory only, which loses a consultation's typing to a reload or a flat battery while the hub is away.
- **Own queue:** not outbox entries, because a note changes while it waits. A request that may have arrived is repeated unchanged under its key before anything newer is sent.

## D074 The catalogue is a drug database plus the clinic's own list, searched by our own rules (2027-01-01)

- **Two sources:** the licensed database stays behind an adapter and is indexed in memory; only what a clinic adds is in Postgres, with row-level security and sync. Rejected: loading the database into every clinic's tables, which multiplies a few hundred thousand rows by clinic and makes each update a sync.
- **Demonstration data:** invented brands over real salt names. Offered only with demo data on and to the demo clinic, so it cannot reach a live one. A live clinic has only its own list until a database is licensed, and the screen says so.
- **Search in `core`:** edit distance over the distinct words, the same on hub and cloud. Rejected: `pg_trgm`, which is weak on short words and swapped letters and needs an extension in both Postgres and PGlite.
- **Safety:** figures are never respelt, so 500 cannot find 650. A respelt match says "Check the name" and Enter alone does not take it, because look-alike names are common.
- **No editing:** a wrong entry is taken off and added again. Doctors and pharmacists add and remove; the owner can read, so the activity log shows them what changed.
- **Listed in the page:** matches appear under the box, not in a pop-up, which hid the rest of the screen from screen readers.
- **Offline:** not cached on devices; the hub is on the clinic's network.

## D075 The prescription is one draft, kept whole, and never guesses what was meant (2027-01-01)

- **Shape:** one row a doctor, patient and date, lines in `jsonb`, writable on its date and the next like the note. Versions and signing are 5.7.
- **Never mixed:** a clash, between screens or between hub and cloud, keeps one whole prescription (the doctor picks on screen; sync takes the later, and both are in the audit log). Rejected: merging by line, which can make a prescription nobody wrote.
- **Words copied:** brand, salts and form are copied from the catalogue. A typed name has no salts or form and is shown as typed; 5.6 must say "Not checked" for it.
- **Typing:** "When" takes `1-0-1`, `101`, codes (BD, TDS, SOS) or words; "For how long" takes `5`, `2w`, `1m`, `cont`. What was understood is read back under the box. Rejected: one box parsing the whole line, where a wrong split is easy to miss.
- **Refused:** figures that are not a pattern; a bare number as the dose of a liquid, drops, injection or typed name; and a dose beside a pattern with counts above 1, which could be read as a multiple. Duration may be left out, and the line says so.
- **Who:** doctors only. The desk and pharmacy get signed prescriptions later (5.7, 10.x).
- **Not yet "current medicines":** an unsigned draft is not fed into the patient summary.
- **Offline:** unsent prescriptions wait on the device, as notes do (D073), through the same code. With the hub away a medicine can be typed by name.

## D076 One tap adds to the prescription, and habits never dose a child (2027-01-01)

- **Favourites are worked out, not starred:** the medicines a doctor has written on two prescriptions or more, most often first, with the way they most often write each. Rejected: a list to keep by hand, which stays empty in a busy clinic.
- **Usual doses:** learnt only from, and filled only for, adults (18 and over) of known age. A child's dose goes by weight and age, so the boxes stay empty. A filled line opens to be read and says it was filled; Enter accepts it.
- **Templates:** each doctor's own, 30 at most, saved from today's prescription. A name in use is refused rather than written over.
- **Repeat last:** the latest earlier prescription with medicines, whoever wrote it, with its date and doctor beside the button. Rejected: only the asking doctor's own, which misses a colleague's ongoing treatment.
- **Adding only:** templates and repeats never change or remove a line, skip a medicine already there, and can be undone until something else changes. Doses are copied as written, for children too, with a notice to check them.
- **Offline:** what was loaded is kept on the device; it names no patient and goes when someone else signs in.
- **Not done:** a medicine taken off the catalogue can still be among the favourites if it was prescribed before.

## D077 The safety check warns on any evidence and clears nothing on a guess (2027-01-02)

- **Where:** a pure rule in `core`, run by the hub, which holds the allergies and the drug database. Facts about medicines (classes, interactions, cross-allergy) come through the drug adapter. Rejected: rules on the device, which would need allergy lists stored there (D072).
- **Not checked** is listed item by item: no database, one not updated for 180 days, a salt it does not know, any typed name, an allergy or current medicine that is not wholly a known name, and allergies never recorded. Such items still warn where something matches. "No warnings found" shows only when that list is empty and there are no warnings.
- **Against:** the lines with each other, recorded allergies and recorded current medicines. Not earlier unsigned prescriptions (D075), and not one current medicine against another.
- **Severity:** severe, moderate, minor. Allergy to the salt, its spelling, brand or group is severe; to a related group as the database says. One salt on two lines is severe; against a current medicine moderate, as it is usually the same course carried on; on the skin minor. Two of one group are moderate. Interactions take the database's severity.
- **Override:** only severe warnings ask for a reason, so that reasons stay worth reading. Rejected: one for every warning. A reason belongs to the warning and its lines, so a medicine taken off and added again asks again. It is saved with the prescription, audited and synced. Templates and repeats do not carry it.
- **Drafts are not blocked:** a draft saves with an unexplained warning. Signing (5.7) must refuse it (`unexplained`).
- **Not done:** age, pregnancy, kidney function and dose limits.
- **Offline:** internet loss changes nothing. Without the hub, or while asking, the screen says "Not checked"; no result is stored on the device.

## D078 A prescription is signed on the hub into a version that never changes (2027-01-02)

- **Shape:** the draft stays the working copy; signing copies it into `signed_prescriptions`, which the application can only add to. A correction is the next version, signed the same way; an empty one withdraws. Rejected: a signed flag on the draft, which an edit would overwrite.
- **Two servers:** rows have their own IDs and no unique version number, so two signings made apart are both kept and the later stands. Rejected: holding one back, which would hide a paper already handed to a patient.
- **Safety:** checked again at signing. A severe warning needs its reason. "Not checked" does not block, since a typed name or unrecorded allergies are common and a block would push prescribing back to paper: the confirmation says parts did not run, the server refuses if it finds anything the screen did not show, and the gaps are kept on the record and in the log. The printed sheet claims no check.
- **Who:** a doctor signs only their own draft, on its date or the next. Rejected for now: the desk and pharmacy reading or printing signed ones (10.x can add a permission).
- **What is printed:** a copy of the letterhead, doctor, registration number and patient taken at signing, with a space to sign by hand: this is not a digital signature under the IT Act. English only; the patient's language is 8.4. Only a version that stands can be printed.
- **PDF:** the browser's "Save as PDF". Rejected: building PDFs ourselves, as the common libraries do not shape Indian scripts. Sending one by WhatsApp (8.x) will need a server-side renderer.
- **Current medicines:** worked out from signed lines, not written into the ledger: for the course given, 180 days for "continue", 30 where no length was given; the latest prescription of a medicine speaks for it. Rejected: ledger entries at signing, which would need taking off by hand.
- **Offline:** see ARCHITECTURE "Prescriptions": the hub is needed, the internet is not, and no signing is queued.

## D079 Vital signs are an append-only ledger, queued like other entries; growth is placed on WHO references (2027-01-02)

- **Shape:** one row for what was measured at one time, each measure its own nullable column. A wrong row is struck out by another that names it, then recorded again. Rejected: editing in place, and one row a measure, which would separate a blood pressure from its visit.
- **Who:** doctors and the desk record, read and strike, as there is no nurse role and the desk takes vitals. An owner who is neither does not see them. Rejected: doctors only, which leaves nobody to measure.
- **Units:** kg, cm, mmHg and °F, which Indian clinics use for temperature. Limits refuse slips of the finger; no reading is called normal or abnormal, since no such check is made.
- **Offline:** every reading goes to the device's outbox first and from there to the hub, online or not. It keeps the time measured and is accepted up to 30 days later. Earlier readings and growth charts need the hub; nothing read is kept on the device. Striking out needs the hub.
- **Growth:** WHO Child Growth Standards to five years (weight, length or height, head, BMI) and the WHO 2007 reference after (height and BMI to 19, weight to 10), bundled, with percentiles 3, 15, 50, 85 and 97. Beyond 3 SD only the side is said, as the WHO computes those differently. No chart for an age typed in years, or sex "other"; prematurity is not corrected. Not bundled: the Indian Academy of Pediatrics 2015 charts for 5 to 18 years, which Indian paediatricians prefer and whose numbers are not published as tables we can use.
- **Child's weight on the prescription:** under 18, the latest weight of the past 30 days, with its date, copied into the signed sheet. A weight recorded after signing appears only when a changed prescription is signed.

## D080 A certificate is issued once, only cancelled, and checked online by a code (2027-01-02)

- **Shape:** issued in one step after a confirmation, into a table the application can only add to, with the letterhead and patient as they stood. No draft is kept and nothing is edited or versioned: a wrong one is cancelled, with a reason, and a new one issued, so each paper has its own code. Rejected: versions as prescriptions have, which would leave one code naming two papers.
- **Who:** doctors only, to issue, read, print and cancel. Any doctor may cancel, so that a doctor who has left does not leave a certificate standing; who did is recorded.
- **Dates:** rest or fitness may start up to 30 days before or after the day of issue; rest runs 180 days at most. These are our own limits against slips, not a legal rule.
- **Code:** 128 random bits in the part of the address after `#`. Rejected: a signature inside the QR code, checkable offline, which needs keys to be handed to strangers and still could not tell of a cancellation.
- **What a check shows:** enough to compare with the paper (name, dates, doctor, registration number), not the illness or why someone was referred, as the checker is often an employer.
- **Record in a letter:** "Add from the record" copies allergies, conditions, medicines and vital signs into the box as text the doctor reads and changes; what is issued is what was on screen. Allergies never asked about read "Not recorded".
- **Language:** printed in English; the check page is translated.
- **Offline:** the hub is needed and the internet is not; issuing is never queued, like signing (D078).

## D081 Handwriting is a ledger of strokes beside the visit note (2027-01-02)

- **Beside, not instead:** one sheet for each doctor, patient and date, written on its date and the next, as notes are. It is not read, searched or safety checked, and the screen says so. Rejected: reading it into the record, which is Phase 6 and needs review by the doctor.
- **Strokes, not a picture:** points with pressure on a sheet of 1000 by 1400 units. Small, sharp at any size, drawn in the theme's ink. Rejected: saving images, which are large and merge badly.
- **Only added and rubbed out:** each save is a new row of strokes drawn and names of strokes rubbed out, never changed or removed. Two devices writing apart are put together with no clash to settle. Rubbing out hides a whole stroke.
- **Offline:** waits on the device through the same queue as notes (D073).
- **Opened on purpose:** the sheet is read-only until "Write by hand", so that scrolling with a finger cannot mark it. A finger writes until a stylus has been used; after that touches are taken for the palm.
- **One sheet:** about 30,000 points. More pages can be added if doctors fill it.

## D082 Merging two records keeps both signed prescriptions (2027-01-02)

- **Found in the Phase 5 review:** versions were grouped by doctor and date across merged records, so one doctor's prescriptions for two duplicate records on one day left one shown as replaced and out of the safety check.
- **Chosen:** a prescription is one doctor's, for one visit of one record (`visitKey`). After a merge both stand and count as current medicines, which can only warn more.
- **Cost:** a signed prescription of the merged-away record cannot be corrected or withdrawn from the record in use; it ends with its course. Separating the records and signing there does it. Rejected: treating the later one as a correction, which drops medicines nobody chose to stop.

## D083 Full tests queued on GitHub, demo data with every feature (2027-01-02)

Each commit is pushed to `ci-queue`, where CI runs the full suite while the next package is built; a failure is handed to the next session. Sessions run only affected browser specs. Rejected: a local parallel queue, which an 8 GB machine already swapping cannot carry; running fewer tests. Demo data grows with each feature and is removed before shipping (16.8). `main` is still pushed only at the end of a phase.

## D084 Paper is photographed, straightened and checked on the device (2027-01-02)

- **Camera:** a file input with `capture`, which opens the phone's own camera (focus, flash, full size) with no connection and no camera permission. Rejected: our own live viewfinder, which needs a trusted address and handles focus worse.
- **Image work:** our own small code in `core/paper`: the page as the bright part of the photo, or as what a visible edge shuts in; the corners can always be moved. Rejected: OpenCV (megabytes of WebAssembly in the offline app) and a model for finding pages.
- **Warnings:** blur and glare warn and never block; a check that cannot judge says "Not checked". The limits are set on drawn pictures and need real photos (6.7).
- **Kept:** the straightened page only, doctors only, never changed, through the outbox, as base64 text in `paper_pages` so sync carries it unchanged. Rejected: the original photo (large, and shows the table and whatever is on it), and files on disk (a second thing to sync and back up).
- **Cost:** each page adds up to 600 KB to the database and backups. A page photographed on the wrong record cannot yet be taken off it.

## D085 Demo activity is its own seed, renewed each day (2027-01-02)

- **Where:** `packages/db/src/seed/activity.ts`, run after the demo clinic when the hub starts. History is added once; today's queue and the coming week's bookings once for each day, named by date. Rejected: filling through the API, which cannot write past visits.
- **Honest signatures:** seeded signed prescriptions record that the safety check did not run.
- **Off for browser tests:** `CLINICKEL_SEED_DEMO_ACTIVITY=false`, as they count their own tokens and bookings.
- **Cost:** rows are written directly, so they have no audit entries, and a hub left running past midnight gets the new day's queue at its next start.

## D086 Photos are read by Claude, on request, into a draft kept apart from the record (2027-01-02)

- **Model:** `claude-opus-5-6` through the official SDK, high effort, structured output, with server-side fallback to another model when one declines. Rejected: a smaller model (a wrong dose costs more than the tokens) and OCR with our own parsing (poor on handwriting). Not yet measured on any page (6.7).
- **When:** only when the doctor presses "Read the writing", so no picture leaves without someone choosing it. Rejected: reading every photo as it arrives.
- **How:** asking saves a request and an event; a job calls the reader outside any transaction. With no internet it waits and is retried, and is given up after three days.
- **Blanks, not guesses:** the prompt asks for a certainty on every field, and `tidyReading` in core blanks what was unreadable and any medicine name with doubt marked in it, whatever the model sent. A confidence is the model's own opinion, so 6.4 must not treat `high` as checked.
- **Kept:** `paper_reading_requests` and `paper_readings`, append-only and synced, so that 6.5 and 6.7 can compare a draft with what the doctor made of it.
- **Without a key:** the demo clinic gets the simulator, which says it invented its answer; any other clinic is told reading is not set up.
- **Cost:** one call per page with thinking, likely a few US cents at most; not measured. The key is the clinic server's own, so each hub holds it.

## D087 A medicine read from paper is suggested only where the paper bears it out (2027-01-02)

- **Suggested:** only a catalogue entry whose name is the one written, and whose strength and form do not contradict what is written. A name that is merely close, an unlisted or unreadable strength, or another form gives a list to choose from and no suggestion. Rejected: taking the best score of the misspelling search, which always has an answer.
- **Habit:** the asking doctor's adult prescriptions settle only what the paper left open (a strength or form not written), flagged, and never for a child or a patient of unknown age. Rejected: using habit to repair a doubtful name.
- **Look-alikes:** flagged by rule (a few letters apart, roughly alike in sound, or one name beginning or ending the other), even when the name was read exactly. There is no curated list of confused pairs; a licensed database (16.4) should add one.
- **Totals:** `625` is taken as 500 + 125 of a combination, and said to be a total.
- **When:** worked out each time a page is shown and not stored, so that it follows today's catalogue. Rejected: storing it with the reading, which goes stale. 6.4 must keep what the doctor chose.
- **Offline:** matching is done by the hub; with the hub out of reach no draft is shown.

## D088 A draft from paper enters the visit only as a whole review, checked field by field (2027-01-02)

- **Where it goes:** today's visit note and prescription of the doctor reviewing, appended under what is there. Both stay unsigned, so the safety check and signing apply as to anything typed. Rejected: a separate record from paper (a second place to look, unchecked), and writing to the paper's own date (notes close after a day, and the date is itself read by machine).
- **What needs a tick:** medicine, dose, frequency and duration of every medicine kept, read or not, and instructions where read, whatever the confidence; note items and follow-up only where not read clearly; and that something was missed, where the reader said so. A change removes the tick. The hub applies the same rule (`reviewProblem`) and refuses otherwise.
- **All at once:** one command writes note, prescription and `paper_reviews` in one transaction, once for a page. A medicine already on the prescription is left as it was and named; the same one twice on the page stays twice.
- **Not taken:** vitals and the paper's date are shown only. Vitals need units and ranges that free text does not give.
- **Wrong page:** it can be set aside, which is recorded in the same ledger and never undone.
- **Kept for later:** `paper_reviews` holds what the doctor made of each field, for learning (6.5) and accuracy (6.7).

## D089 Learning from a doctor's corrections is narrow, worked out each time, and always ticked (2027-01-02)

- **Source:** the doctor's own used pages, latest winning. No table of rules: nothing new to sync, and putting the reading back unlearns. Rejected: a stored dictionary with its own screen (more to keep right; can be added if doctors ask).
- **Words** (notes and instructions): carried only for what is written as an abbreviation (capitals, a stroke or stop, no vowel) and expands it letter for letter, or for one letter wrong inside a word of five or more with the same ends. Rejected: repeating any correction, which would turn "left" into "right" or "febrile" into "afebrile".
- **Frequency and duration:** only where what was read means nothing to the app. **Dose:** never. **Figures:** no rule brings in one that was not read.
- **Medicines:** the choice made before for the same name, strength and form, if the name bears it out and the paper does not contradict it; with the strength not written, adults only, learnt from an adult.
- **Shown:** pre-filled, marked as from an earlier correction, and ticked before it can be added, even where the reading was certain.
- **Limits:** the doctor reviewing is taken to be the writer of the page. The rules have met no real handwriting (6.7).

## D090 Dictation is written out in short clips, checked, then added to the note (2027-01-02)

- **Provider:** Sarvam `saaras:v4` in `codemix` mode, **provisionally**: made for Indian languages, writes Hindi in Devanagari and English in Latin letters, takes key terms, billed in rupees (₹0.49 a minute plus GST, its price page, 2027-01-02). No key exists, so **no recording has been sent to any service and no accuracy is known**.
- **Bake-off:** `server/dictation/bake.ts` scores Sarvam and Deepgram Nova-3 multilingual on the same recordings: word errors, key terms missed, and numbers never said (a wrong dose). Choose on medicine names and numbers first. Not compared: Google, OpenAI, ElevenLabs; each needs only an adapter.
- **Clips of 25 seconds:** Sarvam takes at most 30 at once. A word at a cut may be lost; the doctor reads everything. Rejected: streaming, which has nothing to offer a weak connection.
- **Nothing kept on the server:** the words are a draft on the device until the doctor adds them. So a sending is not idempotent: a lost answer is sent, and billed, again.
- **Into the note only:** headings said aloud sort the words; where none was heard the doctor chooses. Medicines are not turned into prescription lines: that needs structured reading, matching and confirmation (6.6b).

## D091 Medicines are picked out of a dictation on request, and stand only on words that are there (2027-01-02)

- **Reader:** `claude-opus-5-6`, medium effort (the doctor is waiting), structured output, behind the `SpokenReader` adapter, with the same key as for paper. Rejected: rules of our own (Hindi and English word order and number words), and a smaller model before anything is measured (6.7).
- **When:** only when the doctor presses "Find the medicines", on the words as they have corrected them.
- **Nothing unsaid:** each part comes with the words it was taken from. Core blanks a part whose words are not in the transcript, a name that is not in it as spelt, and figures that differ from the figures said. Figures said as words cannot be compared, so they are marked doubtful.
- **Frequency:** turned into `TDS` or `0-0-1`, unlike paper, because speech has no notation; shown as worked out, beside the words.
- **Confirmation:** as for paper (D088): medicine, dose, frequency, duration and heard instructions are ticked. The server keeps no draft, so the request carries it; the rule for the four main parts does not depend on what the draft says.
- **Not kept:** no table and no learning from these corrections; the audit log has the asking and the prescription before and after. Rejected: a ledger like `paper_reviews`, until the scorecard or learning needs it.
- **Offline:** not queued. A list arriving later, away from the patient, is worse than typing two medicines.

## D092 The scorecard scores what the doctor is offered, on invented sets until real ones exist (2027-01-02)

- **Measured:** each medicine as the review screen fills it in (`core/paper/offered.ts`, now shared with the screen), after tidying, matching and learning. Rejected: scoring the reader's raw answer, which is not what reaches a prescription.
- **"Passes unflagged"** (Phase 6 exit) means a wrong value that could be added without a tick. Every part of a medicine is ticked (D088), so a test holds this at nil. The stricter count, wrong and **shown as sure**, is published beside it and is not nil: a figure confidently misread, or a medicine to be stopped listed as prescribed, looks like any other. Neither is a missed line the reader does not mention.
- **Recorded answers**, with mistakes written in, because there is no key and no real page. They test the app's handling, not the reader's accuracy, and the published page says so. Rejected: drawing synthetic pages in a handwriting font and calling the result accuracy.
- **Over time:** `docs/accuracy/history.jsonl`, a line added when a set, reader or score changes, and `docs/ACCURACY.md` written from it. `pnpm check` fails while either is stale. Rejected: a database table and a screen; this is the makers' measure, not a clinic's.
- **Real readers:** the same command with a Claude key, on the set's transcripts or a folder of photos kept outside the repository.
- **Not measured:** speech to text (the bake-off, D090) and note text.

## D093 A count of the medicines is ticked, and the Phase 6 exit is read as nothing added unconfirmed (2027-01-02)

- **Count:** a reader can skip a line without saying so, leaving nothing on screen to tick. Before adding from a page, or from a dictation with at least one medicine found, the doctor ticks that the medicines were counted (`reviewKeys`, key `complete`), which the server requires. It prompts a look and cannot find the line. Rejected: a warning only, which is read once and then not at all.
- **Exit:** "no wrong medicine or dose passes unflagged" is met in the sense of D092: none can reach the record without the doctor's tick on it. It is not met in the sense of every wrong value being marked doubtful, which no check can do for a confident misreading. Rejected: marking every value doubtful, which would make the mark say nothing.

## D094 Bills are priced by the hub from the clinic's lists, include GST, and are never edited (2027-01-02)

- **Lines:** a listed item or a doctor's consultation or follow-up fee. The request sends the price shown; the hub takes its own and refuses if they differ. Rejected: free-text lines and typed prices, which would bill anything and go round the discount limits of 7.4. A missing item is added by the owner, which works offline.
- **GST per item:** exempt, or 0, 5, 18 or 40%. Prices include it, so the total is the listed price. Consultations are exempt (SAC 999312). Supplies are within one state, so half is CGST and half SGST, equal to the paisa; no IGST. **Rates, codes and which items are exempt need the clinic's accountant.**
- **GSTIN by branch**, checked including its check character. Without one no GST is charged or shown. The bill is named a bill, bill of supply, tax invoice or invoice-cum-bill of supply from what is on it.
- **No round-off** to whole rupees: prices set in whole rupees give whole totals.
- **Who:** the owner sets prices and GSTINs; owner and receptionist issue; pharmacist and accountant read. A doctor who is not also one of these sees no bills. Pharmacists issue from 10.3, with medicine sales.
- **Append-only.** A wrong bill is cancelled by a credit note (7.3), not changed.

## D095 Each server numbers its own bills, by branch and financial year (2027-01-02)

- **Number:** two characters from the branch's ID, `H` for the hub or `C` for the cloud, the financial year and a serial, such as `4KH/2627-00001` (GST allows 16 characters and several series). The serial is the highest held plus one, taken with the clinic row locked.
- **Why:** hub and cloud cannot ask each other during an outage. Rejected: numbers given later by the cloud, which would leave a printed bill without one.
- **Risk:** a hub restored or replaced before it has every bill it issued back could reuse a number; two hubs billing for one branch would too. The second bill then cannot be applied on the other side and waits in `sync_held`, which the owner's screen reports.

## D096 Money is a ledger of payments, advance uses and checks (2027-01-02)

- **Entries:** `payments` (cash, UPI or card; with no bill it is an advance), `advance_uses` (advance put on a bill; no money moves) and `payment_checks`. All are only ever added. Paid, due and advance held are always added up (`core/billing/payments.ts`), so hub and cloud entries simply sum. Rejected: a status or balance column on the bill.
- **Split:** one request with up to one amount each of cash, UPI, card and advance. Nothing over the amount due is accepted; extra money is taken as an advance, knowingly.
- **Two servers:** each refuses overpaying or overusing from what it holds. If both took money or used an advance during an outage, both entries stand: the bill shows “paid twice over”, or the advance goes below zero, for the clinic to refund (7.3).
- **A wrong entry** cannot yet be corrected, except UPI money that did not arrive. Refunds and reversals are 7.3.
- **Who:** owner and receptionist take money; pharmacist and accountant read.
- **Not yet:** numbered receipts. An advance against a taxed service may need a GST receipt voucher; ask the accountant.

## D097 UPI: a QR code for the exact amount, and “received” only when something confirmed it (2027-01-02)

- **Code:** from the branch's UPI ID, which only the owner sets, with the amount filled in. A gateway, when connected, makes the code and says whether it was paid; without one, or with it away, the hub writes the standard `upi://pay` link itself, which needs no internet on the hub. Rejected: UPI only through a gateway, which would stop working with the internet.
- **Confirmed** only if the server itself asks the gateway at the time of recording and the amount matches. The screen's word is not taken. Otherwise the payment is recorded “to verify”, counts as paid, and is listed on the day's bills until someone says the money arrived or did not. “Did not arrive” makes the amount due again. One look per payment.
- **Desk checks its own:** the receptionist may answer it, as they see the phone or soundbox; the log names who. Rejected: owner or accountant only, which would leave the list long all day.
- **One code, one payment:** a second use is refused.
- **Card:** recorded only, from the terminal's slip; no terminal integration. A reference with 13 or more digits in a row is refused, so no card number is kept.

## D098 A bill is cancelled whole, by a credit note, and only by the owner (2027-01-02)

- **Credit note:** its own row in `credit_notes` with a reason, the bill’s totals and its own series (`4KHN/2627-00001`, numbered as D095). The bill is not touched; it owes nothing once a note names it. To correct a bill, cancel it and issue another. Rejected: part credits, which come with returns of medicines (10.3).
- **Owner only:** a cancellation takes away what a patient owes, so whoever takes the money cannot do it. Rejected: the desk cancelling its own same-day bills.
- **Two servers** may each cancel one bill during an outage. Both notes are kept and the earlier one counts; 7.7 must report one per bill. Rejected: a unique note per bill, which would leave the second held for ever.
- **Ask the accountant:** the time limit for a GST credit note, and what it must show when printed (7.9).

## D099 Money paid over is held for the patient; a wrong entry is struck off, not deleted (2027-01-02)

- **One pot:** advance, plus whatever was paid on a cancelled bill or beyond a bill’s total, is the money held for the patient. It can pay another bill or be given back. Rejected: moving or refunding payment by payment.
- **Refunds** (`refunds`) come only out of that pot, never more than is held, and not UPI money nobody has seen. So a live bill cannot be refunded without first cancelling it. By owner or receptionist, with a reason. Clinickel records the refund; it sends no money.
- **Wrong entry:** a `payment_checks` row with a reason (“struck off”) stops a payment counting, so no money is said to have moved. Owner or accountant only, since it removes money from the books. Not for UPI the gateway confirmed, nor where the money has since been used or given back.
- **Dues** are every bill not cancelled with money still to pay, oldest first (the oldest 200 are shown; the total counts all).

## D100 A discount over a role’s limit is a request the owner answers, and the approval is for that bill only (2027-01-02)

- **Limits** are a percent of the bill before discount, set by the owner for each role that raises bills (today only reception). Unset means 0: every discount is approved. The owner, past the second factor, has no limit. Rejected: limits in rupees, which mean little across a ₹50 dressing and a ₹5,000 procedure.
- **One discount on the whole bill**, in rupees, always with a reason. It is shared over the lines in proportion and reduces the value GST is worked out on, as a discount given on the invoice does. Rejected: a discount line of its own (no rate to tax it at), per-line discounts (more typing). **Ask the accountant** before go-live.
- **Approval** is the owner signing in to Clinickel on their phone: on the clinic’s network with no internet, or in the cloud once the request has synced. A notice on every screen says one is waiting. No message is sent: rejected until there is a real message service (8.x), since a text would reach nobody from an offline hub.
- **What is approved** is stored with the request (items, prices, discount, reason). The desk issues the bill from the request alone, once, the same day; a changed price means asking again. Rejected: a code the owner reads out (can be passed around); the bill issuing itself on approval (the patient may have left).
- **Two servers:** requests and answers are only added. A refusal beats an approval given on the other side. If both issued on one approval while apart, both bills are kept; cancel one.
- Cancelling, striking off and refunds stay as they are (D098, D099): no phone approval.

## D101 The cash drawer is matched by branch and day, and no count replaces another (2027-01-02)

- **Expected** is the opening cash, plus cash payments that count, less cash given back, for the hub’s day. Added up on each read; no running balance.
- **Opening** is entered each day. It is compared with what the last count left, plus cash recorded since; where a later day was opened and never counted, with that opening plus cash since. A difference (money banked or taken home overnight) needs a reason.
- **Count** needs that day’s opening, and a reason for any difference. It stores what the ledgers said, so a later strike-off or late payment shows on the closed day. Money taken out during the day is a difference with its reason until 7.6 records expenses.
- **Today only:** the drawer can be counted on its own day alone, as it holds the next day’s money afterwards. A missed day shows in the next opening.
- **Who:** owner and receptionist record; accountant reads. One drawer per branch, not per person.
- **Not a blind count:** the expected amount is on screen. Rejected for now: hiding it, which helps against careless counting but not against someone who can see the day’s bills.
- **Two servers:** entries are only added; the latest by time stands, and all are kept.

## D102 Expenses are a ledger apart from patients’ money, and the desk records only petty cash (2027-01-02)

- **Ledger:** expenses, payments to them and strike-offs are only added. A wrong entry is struck off with a reason (payments first, then the expense), never edited. A vendor’s record can be edited; each expense keeps the GSTIN it had.
- **Vendor or not:** without a vendor an expense is paid in full when recorded, as money cannot be owed to nobody. A vendor’s bill may be paid now, in part or later, and its number cannot be entered twice while it stands.
- **Who:** owner and accountant see the book, record, pay and strike off. The desk records only petty cash: no vendor, today, in full, from the drawer. Rent and salaries stay out of its view, except any paid in cash, which the drawer lists for whoever counts it.
- **Cash:** dated the day it is paid, comes out of expected cash, and is refused where the ledgers show the drawer holds less. Other ways of paying may be dated back.
- **GST:** one amount of tax inside each total, as the vendor’s bill shows it. Rejected for now: lines and rates per expense, which 7.7 does not need for an input tax total.
- **Not done:** stock from a supplier’s bill (phase 10), staff salaries worked out (phase 12), attaching the bill’s photo, money moved between the drawer and the bank.

## D103 GST figures and Tally files are made from the ledgers when asked for, and nothing is filed from here (2027-01-02)

- **Report:** sales by rate and by HSN/SAC, nil and exempt apart, bill number series, and GST paid on purchases, for a period of up to a year, one GSTIN at a time. A credit note counts in the period of the note; a bill keeps the GSTIN it was issued under. Added up on each read, so there is nothing to keep in step.
- **For the accountant, not the portal:** CSV tables, not GSTR-1 or GSTR-3B files. Rejected for now: the portal's JSON, whose format changes and which nobody here can check.
- **Input tax** is listed, not claimed: expenses with a vendor GSTIN, marked IGST where its state differs. How much a clinic with exempt sales may claim is for the accountant.
- **Tally:** two XML files, ledgers then vouchers (sales, credit notes, receipts, payments, expense journals), for every branch the reader works at. All patients are one ledger and no voucher names one: the books need no patient details. Each voucher's GUID is its record's ID. Struck-off entries are left out; one struck off after an import must be removed in Tally by hand.
- **Who:** owner and accountant. Each file taken is written to the audit log.
- **Offline:** needs the server (hub or cloud) the device talks to; the screen says so. The figures are what that server holds.
- **Ask the accountant:** whether one Patients ledger suits them, and the ledger names and groups.

## D104 Insurance papers are filled from the records and handed over by people; a doctor chooses what is clinical (2027-01-02)

- **Reimbursement only:** the patient pays the clinic and claims. Cashless claims, where an insurer pays the clinic, need an insurer or TPA agreement and a way to book their money; not built.
- **Our own form:** one outpatient claim form, filled from the policy, patient and bills, with blanks left where nothing is recorded. Insurers have their own forms, which differ and change; the printed pack goes with theirs. Rejected: copying any insurer's form.
- **Nothing is sent:** no insurer or TPA is contacted, so there is no adapter. Status is what a person records.
- **Ledger:** a claim copies the policy as it stood; claims, statuses and releases are only added. A wrong status is put right by a further one with a reason. A bill is on one claim at a time, freed by rejection or withdrawal, and the amount claimed is the bills' total. A status moves no money in the books.
- **Clinical papers:** the desk prepares and prints, but sees no clinical record. A doctor attaches the diagnosis (typed for the claim), signed prescriptions and certificates; only then do they print, for owner, desk and doctors. One since replaced or cancelled is left out. A claim with a cancelled bill does not print.
- **Policy dates:** a bill outside them is flagged; without both dates the screen says they were not checked. Cover for an illness or item is never judged.
- **Offline:** on the hub it all works with no internet. A device that cannot reach the hub shows and queues nothing, and says so.
- **Not done:** scanned ID or policy cards and reports in the pack (a checklist asks for them), inpatient claim forms, reminders for claims left waiting.

## D105 Bills print through the browser, in one A4 and one thermal layout, from what the screen holds (2027-01-02)

- **Browser printing:** no printer protocol or adapter. Any printer with a system driver works, A4 also saves as PDF, and it needs no internet. Rejected for now: ESC/POS from the hub.
- **Two buttons, no setting:** the desk picks A4 or receipt each time, as one counter may have both printers. The receipt sets no paper length and narrows from 80 mm to 58 mm.
- **Content:** the clinic, branch and patient as they stood at issue; number, date, items with HSN/SAC, rate, discount and GST; total (in words on A4); place of supply and reverse charge where there is a GSTIN. The logo and tagline are today's, as decoration. The discount's reason and approver and who cancelled are not printed.
- **Money:** payments that count, UPI not yet seen marked "not yet verified", and the balance due, as the screen has them when printed. A cancelled bill says so; its credit note prints separately for the whole bill. Money given back is not tied to a bill, so it is not printed.
- **Language:** English, like other documents.
- **Not done:** numbered receipts for payments, "original/duplicate" marking (prints are not counted), the patient's address (a tax invoice of ₹50,000 or more to an unregistered buyer needs it) and a print log. An accountant must check the wording.

## D106 Phase 7 review: money that moved stays in the books, and branch limits cover every correction (2027-01-02)

- **Struck-off expense with a payment standing** (one server paid what the other struck off): the Tally file keeps the payment, as the cash drawer does. The vendor then shows as owing it back. Rejected: dropping it, which left Tally's cash higher than the drawer.
- **Branch:** striking off a payment and saying whether UPI money arrived now need the payment's branch, like cancelling a bill and striking off an expense.
- **Exit test:** Tally's format is checked by our own reading of its import envelope, as there is no Tally here. Importing the files into a trial company stays a go-live step (INTEGRATIONS).

## D107 WhatsApp is one adapter that behaves as Meta does, with a demo-only phone on screen (2027-01-02)

**Choice.** One `WhatsApp` interface for sending and receiving. The simulator enforces WhatsApp's sizes and the 24-hour reply window, redelivers events until handled, and models a phone or a clinic without internet. The patient's side is a screen at `#/phone`, signed in to nothing, whose routes exist only when the simulator is given: with demo data, which the cloud refuses. Conversations are held in memory; no tables yet.

**Why.** A lenient simulator would let later packages send things the real service refuses. Storing messages belongs with delivery tracking and the inbox (8.2, 8.7), which know what must be kept.

**Consequences.** Offline: sending fails as `unreachable`, so whoever sends must queue it as a job (8.2); what patients send waits with WhatsApp. A real webhook can reach only the cloud, so 8.3 must decide what the hub learns by sync. Demo conversations live in the adapter (`demo.ts`), not the database seed, and go at 16.8 with the simulator's screen.
