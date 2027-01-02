# Clinickel: Build Plan

Status: approved 2026-12-31.

Clinickel runs an Indian outpatient clinic end to end: front desk, doctor, pharmacy, labs, money, staff, owner, and the patient's side on WhatsApp.

**Contents**

1. Ground rules
2. Architecture
3. Tech stack
4. Design system
5. Autonomous build process
6. Phases
7. Feature coverage
8. What the owner must supply
9. Risks and legal checks

---

## 1. Ground rules

These apply in every phase.

1. **The doctor decides.** AI output (photo, voice, inbox triage) is always a draft. Nothing enters the record or reaches a patient as a prescription until a doctor signs it.
2. **Never claim a safety check that did not run.** If the drug database is missing, stale or does not know a medicine, the screen says "Not checked". It never says "No interactions".
3. **Signed clinical records are never edited.** Corrections create a new version. Stock and money are ledgers: entries are added and reversed, never overwritten.
4. **Every outside service sits behind an adapter** with a working simulator. The whole product can be built, tested and demonstrated with no API keys.
5. **Every feature is built offline-first.** A feature is not done until its offline behaviour is defined and tested.
6. **Tenant isolation is enforced by the database**, not only by application code.
7. **No real patient data in the repo**, tests, logs or prompts used during development. The GitHub repo is public.

---

## 2. Architecture

### 2.1 The decision that shapes everything: offline

"The whole clinic keeps running when the internet dies" is harder than caching data in each browser. If reception issues token 14 while the internet is down, the doctor's screen, the pharmacy and the TV all have to see it. Browsers cannot do that between themselves.

Clinickel therefore has a **Clinic Hub**: a small server running on one computer in the clinic (normally the reception PC).

```
  Patients (WhatsApp, web, QR)
              |
     +--------v---------+
     |   Cloud          |  API + worker + Postgres + file storage
     +--------^---------+
              |  two-way sync, resumes after an outage
     +--------v---------+
     |   Clinic Hub     |  the same API + its own Postgres, on the reception PC
     +--^----^----^---^-+
        |    |    |   |     clinic Wi-Fi, no internet needed
   Reception Doctor Pharmacy TV
```

- The hub and the cloud run **the same code** with a different configuration, so there is one set of business rules.
- In-clinic devices always talk to the hub. There is no "switch to offline mode" moment that can fail.
- Each device also has a small local queue (outbox), so a brief Wi-Fi drop or hub restart does not lose work.
- Clinics without a hub can run cloud-only. They get device-level offline: view recent patients and queue up new entries, without sharing between devices.

### 2.2 How conflicts are avoided

| Data | Rule |
|---|---|
| Record IDs | UUIDv7, created on the device, never clash |
| Tokens | The hub issues them. Online bookings draw from a separate reserved quota held by the cloud, so both can issue during an outage |
| Bills | Each issuing point has its own number series, so numbers stay consecutive without internet |
| Stock and payments | Ledger entries, summed. Two offline sales both count; overselling raises an alert |
| Signed prescriptions, reports | Immutable versions, nothing to merge |
| Patient details | Field-level latest change wins, and both values stay in the audit log |
| Allergies | Never auto-removed by a merge. Conflicts keep both and ask the doctor |

What cannot work without internet, and what happens instead: WhatsApp messages queue and send later; online payment links pause while cash and the static UPI QR continue (marked "to verify"); photo and voice AI jobs queue while the original image is saved immediately.

### 2.3 Code layout

A modular monolith in one repository. Modules may use each other only through their public interface, checked by lint in CI.

```
apps/
  web/        Staff app (installable PWA): reception, doctor, pharmacy, owner, TV
  site/       Marketing site, clinic webpages, public booking, patient pages
  server/     API + background worker; runs as "cloud" or "hub"
  hub/        Installer, updater and local certificate setup for the Clinic Hub
packages/
  core/       Business rules by module, no framework code
  db/         Schema, migrations, tenant policies, seed data
  contracts/  Shared validation schemas and API types
  sync/       Change log, outbox, conflict rules
  adapters/   whatsapp, payments, ai, speech, drugs, labs, abdm, video, telephony, storage
  ui/         Design system
  documents/  Prescription, bill and certificate templates
  i18n/       Interface text and the reviewed medical phrase bank
  testing/    Factories, simulators, clock control
```

Modules in `core`: identity, patients, scheduling, queue, encounters, prescribing, documents, billing, messaging, inbox, care-programmes, pharmacy, labs, staff, reporting, growth, consent, interop.

Each write goes through: validate input, check permission, run the rule, save, write the audit entry and an outbox event, all in one database transaction. Notifications, reminders and sync react to outbox events, so a crash cannot leave a saved prescription with no message queued.

### 2.4 Security

- Row-level security in Postgres on every clinic-owned table, with an automated test that fails if a new table lacks it.
- Roles: owner, doctor, receptionist, pharmacist, lab, accountant. Permissions are per action, and clinical notes are hidden from non-clinical roles by default.
- Phone OTP sign-in, a PIN for quick switching on shared computers, a second factor for owners, device registration and remote sign-out.
- Encryption in transit everywhere, including inside the clinic. Encrypted disks and backups. Extra field-level encryption for ABHA numbers and similar identifiers. The hub database is encrypted at rest.
- Append-only, hash-chained audit log covering views of patient records as well as changes.
- Patient links are short-lived, single-purpose and need an OTP for medical content.

---

## 3. Tech stack

| Area | Choice | Why |
|---|---|---|
| Language | TypeScript, strict | One language for browser, cloud and hub |
| Repo | pnpm workspaces + Turborepo | Fast, cached builds |
| Staff app | React 19 + Vite, TanStack Router and Query, PWA | A static app the hub can serve with no internet |
| Public site | Astro with React islands | Fast, search-friendly clinic pages |
| API | Hono + Zod, typed client, OpenAPI | Light enough for a reception PC |
| Database | PostgreSQL + Drizzle | Row-level security, strong constraints, same engine in cloud and hub |
| Local and hub database | embedded-postgres | No Docker needed |
| Fast tests | PGlite | Real Postgres behaviour in memory |
| Background jobs | pg-boss | Uses Postgres, so no Redis to run |
| Live updates | Server-Sent Events + Postgres LISTEN/NOTIFY | Reconnects by itself |
| Device storage | Dexie (IndexedDB) | Outbox and recent records |
| Styling | Tailwind CSS 4 + Radix primitives, own components | Accessible, fully ours to theme |
| Charts | Apache ECharts | Vitals and owner reports |
| PDFs | Typst | Correct Indian-script shaping without running a browser |
| Sign-in | Better Auth | Sessions live in our own database, so they work on the hub |
| AI reading | Claude (vision, structured output) | Handwriting to structured draft |
| Speech | Adapter; Indian-language provider chosen by a bake-off in Phase 6 | Accuracy on mixed Hindi and English decides |
| Files | S3-compatible in cloud, encrypted disk on hub | Portable |
| Tests | Vitest, Playwright, axe | Unit, full flows, accessibility |
| Hosting | Docker image, in an Indian region | Low latency, data stays in India |

Exact versions are pinned in Phase 0, using stable releases only.

---

## 4. Design system

### 4.1 What we take from encord.com

Measured from its live stylesheet and a full-page render:

| Element | Encord | Clinickel use |
|---|---|---|
| Typeface | DM Sans, light 300 headings, tight letter-spacing (-0.02 to -0.04em) | Same for headings; 400/500 for dense clinical screens |
| Labels | DM Mono | Token numbers, IDs, doses, table headers |
| Page | `#FAFAFA` with hairline column rules | Light mode base |
| Ink | `#1B1916` warm near-black | Text, and the large dark panels |
| Accent | Lime `#A6E40E` (hover `#95CD0C`) | Primary button, active token, focus |
| Second accent | Violet `#5E44FF` | AI drafts and annotations only |
| Panels | Warm grey, sage and pale blue-grey blocks | Section grouping |
| Shape | 8-12px corners, 20px on large panels, thin borders, few shadows | Same |

We take the visual language, not the logo, images, illustrations or text.

### 4.2 Our two themes

| Token | Light | Dark |
|---|---|---|
| Page | `#FAFAFA` | `#12110F` |
| Surface | `#FFFFFF` | `#1B1916` |
| Raised | `#F4F2ED` | `#252320` |
| Border | `#E4E2DC` | `#35322D` |
| Text | `#1B1916` | `#F4F2ED` |
| Muted text | `#625D54` | `#A9A397` |
| Accent fill / text on it | `#A6E40E` / `#1B1916` | `#A6E40E` / `#1B1916` |
| AI | `#5E44FF` | `#9C8CFF` |

Encord's site is light only, so the dark theme is our extension of its dark panels. Themes follow the system, with a manual switch saved per user.

### 4.3 Rules specific to a clinic

- Lime is never used as text on a light background, because it is unreadable there.
- Lime means "primary action", never "normal result". Clinical states have their own red, amber and blue, always with an icon and a word.
- Violet always means "AI wrote this, not yet confirmed".
- Two densities: comfortable for reception and tablets, compact for doctor and pharmacy.
- Doctor and billing screens work fully from the keyboard. A command palette (Ctrl/Cmd+K) reaches everything.
- Noto Sans covers Indian scripts, which DM Sans does not.
- WCAG 2.2 AA contrast, checked automatically in both themes.

---

## 5. Autonomous build process

### 5.1 Session rotation

A session cannot reliably measure its own context and swap itself out. The dependable method is to **size the work so that context never fills up**:

- Each phase is split into work packages (listed in section 6), each meant to fit well inside 30-40% of a context window.
- A runner script, `scripts/autopilot.sh`, starts a **fresh Claude Code session for each package**. The new session reads `CLAUDE.md` and `docs/STATUS.md`, does one package, updates the docs, commits and exits.
- If a package turns out too large, the session commits a safe checkpoint, splits the remainder in `STATUS.md` and exits. The next session continues.
- When the usage limit is hit, the runner waits and retries until it resets, then resumes the same package.
- The runner keeps the Mac awake, writes a log for every session, and prevents two copies running at once.
- After three failed attempts, a package is marked blocked with the reason and the runner moves to the next one that does not depend on it. If `main` is broken, fixing it comes first.
- `scripts/autopilot.sh --stop` finishes the current package and stops.

Prerequisites: the Mac stays on and online, and the runner has permission to edit this folder and run build, test and git commands without asking. It uses Claude Code's `auto` permission mode, not the full bypass.

### 5.2 Definition of done for a package

1. Code, tests and offline behaviour are complete.
2. Type check, lint, unit and affected end-to-end tests pass.
3. New screens were opened in a browser and checked in light and dark, on phone and desktop sizes.
4. Permissions, tenant isolation and audit are covered by tests.
5. Docs are updated.
6. Committed.

At the end of each phase, additionally: full test suite, a self-review of the whole phase's changes, fixes, a tagged release, and a push to `main`.

### 5.3 Git rules

- One commit per feature, in Conventional Commits style (`feat(queue): add elderly priority`).
- Direct to `main`, pushed after each phase.
- **No Claude attribution anywhere**: no co-author line, no "Generated with" line. Enforced three ways: a rule in `CLAUDE.md`, attribution switched off in `.claude/settings.json`, and a commit hook that rejects such messages.
- A pre-commit scan blocks secrets, because the repo is public.
- CI on GitHub Actions runs the full checks on every push.

### 5.4 Documents kept up to date

| File | Purpose |
|---|---|
| `CLAUDE.md` | Short rules every session must follow |
| `docs/PLAN.md` | This plan |
| `docs/STATUS.md` | Current package, what is done, what is blocked, handoff notes |
| `docs/DECISIONS.md` | Each significant decision, its alternatives and reasons |
| `docs/ARCHITECTURE.md` | System structure, modules, data model, sync |
| `docs/FLOW.md` | User journeys and state diagrams (token, visit, prescription, bill, order) |
| `docs/DESIGN.md` | Tokens, components, usage rules |
| `docs/SECURITY.md` | Threat model, permission matrix, data retention |
| `docs/INTEGRATIONS.md` | Every adapter: simulator, required keys, how to go live |
| `docs/TESTING.md` | Strategy, how to run, offline test cases |
| `docs/RUNBOOK.md` | Deploy, restore, incident steps, hub support |
| `README.md` | Setup and overview |

---

## 6. Phases

Seventeen phases, 0 to 16. "Exit" is the test a phase must pass before it is pushed.

### Phase 0: Foundation

- **0.1** Repo, workspaces, strict TypeScript, lint with module-boundary rules, formatting, git hooks, all documents in 5.4
- **0.2** Autopilot runner, tested on a dummy package, including the usage-limit retry path
- **0.3** Server skeleton: configuration, errors, structured logs with personal data removed, health checks, cloud and hub modes
- **0.4** Database: embedded Postgres, migrations, tenant policy helper, seed framework with a realistic demo clinic
- **0.5** Transaction pipeline: permission, audit, outbox, idempotency; background jobs
- **0.6** Test harness (unit, database, browser) and CI

**Exit:** one command starts everything on a clean machine; CI is green; the runner completes two packages in two separate sessions unattended.

### Phase 1: Design system and app shell

- **1.1** Tokens, both themes, typography, Indian-script fonts
- **1.2** Base components: buttons, inputs, selects, dialogs, menus, toasts, tabs
- **1.3** Data components: tables, timeline, stat tiles, charts, empty, loading and error states
- **1.4** App shell: role-based navigation, command palette, connection indicator, phone layout
- **1.5** Component gallery with visual and accessibility tests
- **1.6** Interface translation framework (English and Hindi first)

**Exit:** the gallery passes contrast and accessibility checks in both themes.

### Phase 2: Identity, access and patients

- **2.1** Clinics, branches, users, memberships
- **2.2** Phone OTP, PIN switching, owner second factor, devices
- **2.3** Roles, permissions, separate access by role
- **2.4** Audit log and its viewer: who saw or changed what, with before and after
- **2.5** Patient registration by phone number, family under one number, duplicate detection and merging
- **2.6** Consent records: purpose, language, withdrawal, guardians for minors
- **2.7** Clinic setup wizard: hours, doctors, fees, letterhead

**Exit:** automated tests show one clinic cannot read another's data and each role sees only what it should.

### Phase 3: Offline core

Done early, because adding it later would mean rewriting every feature.

- **3.1** Prove the riskiest parts first: hub on the clinic network, trusted local certificate, install and camera access on Android, iOS, Windows
- **3.2** Change log and two-way sync, resumable
- **3.3** Conflict rules from 2.2
- **3.4** Device outbox and recent-record cache
- **3.5** Hub packaging: installer, start on boot, automatic updates with rollback, encrypted local backup
- **3.6** Pairing a device by QR; hub health in the owner's screen
- **3.7** Fault-injection tests: outage mid-write, wrong clocks, duplicate delivery, week-long outage, hub replacement

**Exit:** with internet cut, three devices share patient changes; on reconnection the hub and cloud match exactly.

### Phase 4: Front desk

- **4.1** Doctor schedules, slots, holidays, online and walk-in quotas
- **4.2** Appointments: phone booking screen, reschedule, cancel, no-show
- **4.3** Walk-in tokens and live queue: check-in, vitals, in consultation, done
- **4.4** Priority for emergencies and the elderly, with a fairness rule and a recorded reason
- **4.5** Wait-time estimate from each doctor's actual pace, shown as a range
- **4.6** Public booking page and QR at the door, live token page on the patient's phone
- **4.7** Waiting-room TV: tokens, privacy-safe names, spoken announcements in the local language
- **4.8** Doctor-running-late alerts, sent to affected patients
- **4.9** Reception day view, printed tokens

**Exit:** a simulated 80-patient day with an outage in the middle finishes with no duplicate or lost tokens.

### Phase 5: Doctor's screen

- **5.1** One-page patient summary: history, allergies, current medicines, last visit
- **5.2** Visit notes: complaints, examination, diagnosis, plan, autosave
- **5.3** Medicine catalogue: brand, salt, strength, form; fast search that tolerates misspelling
- **5.4** Prescription writer: dose, timing, duration, instructions, keyboard-first
- **5.5** One-tap templates, the doctor's favourites and usual doses, "repeat last prescription"
- **5.6** Safety engine: allergy, interaction, duplicate-medicine; severity levels; override with reason; "Not checked" state
- **5.7** Signing, versions, printed and PDF prescription with letterhead and registration number
- **5.8** Vitals entry and trend graphs, child growth charts
- **5.9** Medical certificates, fitness certificates, referral letters, with a QR code to verify them
- **5.10** Stylus writing on tablets, kept as ink beside the structured record

Safety engine note: a small demonstration dataset is used for development, visibly labelled, and is technically blocked from use in a live clinic.

**Exit:** a repeat patient's prescription can be completed in under 30 seconds; every safety rule has tests, including unknown medicines.

### Phase 6: Paper and voice to digital (standout 1)

- **6.0** Demo data for everything built so far; later packages add their own
- **6.1** Camera capture: edge detection, straightening, glare and blur warning, works offline
- **6.2** Reading pipeline: Claude vision to structured draft, with a confidence level per field
- **6.3** Matching to the medicine catalogue, using the doctor's own past prescribing as a hint
- **6.4** Review screen: photo beside draft, each field linked to its place on the paper, uncertain fields must be confirmed
- **6.5** Learning each doctor's abbreviations and handwriting corrections
- **6.6** Voice dictation, including mixed Hindi and English; provider bake-off
- **6.7** Accuracy test set and scorecard, tracked over time

An unreadable medicine is left blank, never guessed. Sound-alike and look-alike names always need confirmation.

**Exit:** on the test set, no wrong medicine or dose passes unflagged; accuracy is published in the docs. Synthetic samples are used until real, consented and anonymised ones are supplied.

### Phase 7: Money

- **7.1** Services, prices, bills, GST handling per item
- **7.2** Payments: cash, UPI (dynamic QR), card, split, advance
- **7.3** Dues, refunds, cancellation by credit note
- **7.4** Discount limits by role, with approval from the owner's phone
- **7.5** Daily cash matching: opening, expected, counted, difference with reason
- **7.6** Expenses and vendor payments
- **7.7** GST reports and Tally export
- **7.8** Insurance paperwork: policy details, pre-filled claim forms, document pack, claim status
- **7.9** Printed bills, A4 and thermal

**Exit:** ledger totals always balance under randomised testing; exported files pass Tally's import format checks.

### Phase 8: WhatsApp and the patient's side (standout 2)

- **8.1** WhatsApp adapter and an on-screen simulator that behaves like a phone
- **8.2** Message templates, opt-in and opt-out, sending limits, delivery tracking, SMS fallback, cost per message
- **8.3** Booking by chat, token status, family member selection
- **8.4** Prescription in the patient's language with a medicine timing chart
- **8.5** Reports, bills and full history on request, after OTP
- **8.6** Medicine and follow-up reminders, with "taken" and "stop" replies
- **8.7** Inbox: every message sorted into booking, report, refill, medical question or other; assignment; response time
- **8.8** Paid follow-up questions: price, payment link, doctor answers, automatic refund if unanswered in time
- **8.9** Paid online consultations: video, consent, identity check, remote prescribing limits
- **8.10** Emergency words trigger an immediate "go to hospital or call 112" reply and a staff alert

Medical instructions are translated from a **fixed, human-reviewed phrase bank**, not generated freely by AI. AI sorts inbox messages and suggests replies, but never gives medical advice to patients.

**Exit:** the simulator runs the full path from booking to prescription to paid question to refund.

### Phase 9: Long-term care (standout 3)

- **9.1** Programme engine: enrolment, targets, schedules, tasks
- **9.2** Diabetes, BP, thyroid and asthma programmes
- **9.3** Daily drop-off list: missed follow-ups, lapsed medicines, unfinished tests; ranked, each with its reason
- **9.4** One-tap calling, call outcomes, message follow-up, "recovered patients" count
- **9.5** Child vaccination schedule with catch-up doses
- **9.6** Pregnancy schedule: visits, tests, risk flags
- **9.7** Home BP and sugar readings by WhatsApp or photo, out-of-range values flagged to the doctor
- **9.8** Yearly care plans: what is included, purchase, usage, renewal

The pregnancy module has no field for fetal sex, and flags such text, because recording or disclosing it is illegal in India.

**Exit:** schedules match published references in tests; the drop-off list is correct on a seeded year of data.

### Phase 10: Pharmacy

- **10.1** Items, batches, expiry, racks, barcode scanning
- **10.2** Stock ledger, earliest-expiry-first, stock count and adjustment
- **10.3** Billing straight from the prescription, partial dispensing, returns
- **10.4** Cheaper substitutes: same salt, strength and form only, with doctor and patient consent recorded
- **10.5** Suppliers, purchase orders, receiving goods, purchase returns
- **10.6** Reading supplier invoices from a photo
- **10.7** Expiry and low-stock alerts, reorder suggestions
- **10.8** Refill reminders from days of supply
- **10.9** Registers for controlled medicines

**Exit:** stock always equals the sum of its movements, including sales made offline at two counters.

### Phase 11: Labs

- **11.1** Test catalogue, panels, reference ranges by age and sex
- **11.2** Orders to partner labs by API, email or WhatsApp, with sample labels
- **11.3** Sample tracking: ordered, collected, sent, received, reported
- **11.4** Report intake by upload, email or API; automatic matching to the right patient
- **11.5** Reading values from PDF reports; abnormal values highlighted; trend graphs
- **11.6** Critical-value alerts with acknowledgement; doctor review before release to the patient
- **11.7** Lab prices, settlement with partner labs (no referral commissions)

Automatic attachment needs an order number or two matching identifiers. Anything less goes to a person.

**Exit:** no report in the mismatch test set attaches to the wrong patient.

### Phase 12: Staff, owner and branches

- **12.1** Attendance, shifts, leave
- **12.2** Salaries, advances, deductions, payslips
- **12.3** Task lists, recurring tasks, opening and closing checklists
- **12.4** Owner dashboard: revenue, new vs returning, busiest hours, patients lost
- **12.5** Nightly WhatsApp summary, with anything unusual called out
- **12.6** Multiple doctors: revenue share, separate schedules and templates
- **12.7** Multiple branches: shared patients, stock transfer, combined and per-branch reports

**Exit:** every dashboard number matches the underlying bills and visits, and each can be opened to show them.

### Phase 13: Growth and public site

- **13.1** Marketing site, in the reference style, both themes
- **13.2** Clinic webpage builder: doctors, timings, map, booking, search-engine data
- **13.3** Google review requests after visits
- **13.4** Referral tracking: which doctors, patients and campaigns bring people in
- **13.5** Health camps: fast bulk registration offline, screening, conversion to patients
- **13.6** Consent-based campaigns, with frequency limits

Two limits are built in: review requests go to all patients equally, because filtering out unhappy ones breaks Google's policy; referral tracking has no commission payouts, because medical ethics rules prohibit them.

**Exit:** clinic pages score 95+ in Lighthouse on mobile.

### Phase 14: Health ID and data import

- **14.1** ABHA: create, verify, link, scan and share
- **14.2** Health records in FHIR format, sharing with consent as provider and as viewer, against the simulator
- **14.3** Bulk scan of old paper files, using the Phase 6 pipeline, with a review queue
- **14.4** Import from Excel, CSV and other software: column mapping, dry run, duplicate check, undo
- **14.5** Full export of a clinic's data, so owners are never locked in
- **14.6** Patient rights: access, correction, erasure within legal retention limits

**Exit:** a 10,000-patient import completes, can be undone, and re-running it creates no duplicates.

### Phase 15: Hardening

- **15.1** Security review against OWASP ASVS, dependency audit, fixes
- **15.2** Performance: large clinics, slow phones, a low-end reception PC
- **15.3** Full accessibility pass
- **15.4** Backup and point-in-time restore, rehearsed and timed
- **15.5** Full-day clinic simulation: all roles, with internet, hub and power failures
- **15.6** Monitoring, alerts, error tracking
- **15.7** In-app help and first-day guide for each role
- **15.8** Clean-up: duplication, dead code, documentation check against actual behaviour

**Exit:** no open high-severity findings; restore proven; the clinic day passes.

### Phase 16: Go live (needs the owner's accounts)

- **16.1** Production hosting in India, domains, secrets
- **16.2** Replace simulators with real services one at a time, each checked end to end
- **16.3** WhatsApp number and template approval
- **16.4** Licensed drug database connected and validated against known cases
- **16.5** ABDM sandbox, then certification
- **16.6** Pilot in one clinic, on paper and Clinickel side by side for the first week
- **16.7** Fixes from the pilot, version 1.0
- **16.8** Remove all demo data and the demo seed before shipping

**Exit:** the pilot clinic completes a week with no lost data and no unresolved safety issue.

---

## 7. Feature coverage

Every item requested, and where it is built.

| Area | Item | Package |
|---|---|---|
| Front desk | Booking by WhatsApp / phone / website / QR | 8.3 / 4.2 / 4.6 / 4.6 |
| | Tokens, queue, wait time, TV | 4.3, 4.5, 4.6, 4.7 |
| | Priority, running-late alerts | 4.4, 4.8 |
| | Phone-number and family registration | 2.5 |
| Doctor | Patient summary | 5.1 |
| | Prescription by photo / stylus / voice / templates | 6.1-6.5 / 5.10 / 6.6 / 5.5 |
| | Favourites, repeat last | 5.5 |
| | Allergy, interaction, duplicate warnings | 5.6, 16.4 |
| | Vitals / lab trends | 5.8 / 11.5 |
| | Certificates and referral letters | 5.9 |
| Patient | Prescription in their language | 8.4 |
| | Reports, bills, history | 8.5 |
| | Reminders | 8.6 |
| | Paid consultations and questions | 8.8, 8.9 |
| Long-term care | Four programmes | 9.1, 9.2 |
| | Overdue list, one-tap calling | 9.3, 9.4 |
| | Vaccination, pregnancy | 9.5, 9.6 |
| | Home readings | 9.7 |
| | Yearly plans | 9.8 |
| Labs | Orders, sample tracking | 11.2, 11.3 |
| | Report matching, abnormal values | 11.4, 11.5 |
| Pharmacy | Stock, batches, expiry, suppliers | 10.1, 10.2, 10.5, 10.7 |
| | Prescription billing, substitutes, refills | 10.3, 10.4, 10.8 |
| Money | Bills, UPI, cash, dues, refunds, discounts | 7.1-7.4 |
| | Cash matching, expenses, GST, Tally | 7.5-7.7 |
| | Insurance paperwork | 7.8 |
| Staff | Attendance, shifts, salaries, tasks | 12.1-12.3 |
| | Role access, change log | 2.3, 2.4 |
| Owner | Nightly summary, reports | 12.4, 12.5 |
| | Doctors and branches | 12.6, 12.7 |
| Growth | Reviews, webpage, referrals, camps | 13.2-13.5 |
| Foundation | Offline and sync | Phase 3 |
| | ABHA, consent | 14.1, 14.2, 2.6 |
| | Encryption, backups | Section 2.4, 3.5, 15.4 |
| | Import | 14.3, 14.4 |
| Standout | One-photo prescription | Phase 6 |
| | Paid, organised inbox | 8.7, 8.8 |
| | Daily drop-off list | 9.3 |
| | Runs without internet | Phase 3, 15.5 |

---

## 8. What the owner must supply

Nothing is needed to start. Items marked * have approval or contract steps outside our control, so **apply around Phase 8** rather than at the end.

| Item | For | Without it |
|---|---|---|
| Claude API key | Photo reading, inbox sorting | Simulator replays samples |
| WhatsApp Business account and phone number * | All messaging | On-screen simulator |
| Licensed drug database, e.g. MIMS/CIMS * | Safety warnings | Shows "Not checked"; not ready for real prescribing |
| ABDM sandbox and certification * | ABHA | Simulator |
| Payment gateway, business KYC * | UPI, payment links | Simulator; cash works |
| SMS sender registration * | OTP | Codes shown on screen in development |
| Speech provider key | Voice | Simulator |
| Video provider key | Online consultations | Simulator |
| Cloud account and domain | Hosting | Runs locally |
| 100+ anonymised, consented prescription photos | Accuracy testing | Synthetic samples only |
| A pilot clinic, a reviewing doctor and a reviewing pharmacist | Clinical sign-off | Must not go live |
| Native-speaker review of the phrase bank | Each patient language | That language stays off |

---

## 9. Risks and legal checks

| Risk | Response |
|---|---|
| Misread medicine or dose | Mandatory confirmation, no guessing, measured accuracy, doctor signature |
| Doctor's *personal* WhatsApp cannot be connected | Meta only connects business numbers. The clinic number becomes the front door, and the doctor gets a ready reply to redirect patients |
| WhatsApp message costs | Cost tracking and limits per clinic. Confirm current India rates on Meta's rate card before pricing the product |
| Reception PC fails | Encrypted cloud copy, rehearsed replacement, cloud-only fallback |
| Phones not trusting the hub's certificate | Tested first, in 3.1, before anything depends on it |
| Limited disk and memory on the development Mac (10 GB free, 8 GB RAM) | No Docker, use installed Chrome for tests, runner pauses below 4 GB free |
| Public repository | Secret scanning, no real data. Making it private is recommended |
| Quality drift across many sessions | Fresh sessions, automatic checks, review every phase, clean-up in 15.8 |

To confirm with a lawyer, doctor or accountant before go-live. The software is built to support these, but that is not legal advice:

- **Digital Personal Data Protection Rules 2025:** main obligations are due from May 2027, so consent, breach handling and patient rights are built in from Phase 2.
- **Telemedicine Practice Guidelines:** which medicines may be prescribed remotely. Schedule X and narcotic medicines are blocked in online consultations.
- **GST:** treatment and medicine sales are taxed differently.
- **Record retention, controlled-medicine registers, and rules on advertising by doctors.**
- **ABDM:** go-live needs testing by an approved agency.
