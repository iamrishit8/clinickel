# Integrations

Every outside service has a simulator first. Each adapter records here: simulator behaviour, keys needed, go-live steps.

| Service             | Built in phase | Simulator | Needs from owner                              |
| ------------------- | -------------- | --------- | --------------------------------------------- |
| AI reading (Claude) | 6.2            | in place  | API key                                       |
| Speech              | 6.6            | in place  | provider key                                  |
| Payments            | 7.2            | in place  | gateway account, KYC; the clinic's UPI ID     |
| SMS                 | 2.2            | in place  | provider account, DLT sender and template     |
| WhatsApp            | 8              | in place  | business account, number, sender registration |
| Hub updates         | 3.5            | in place  | a web address for files; a signing key        |
| Video               | 8              | pending   | provider key                                  |
| Drug database       | 5.3            | in place  | licence (e.g. MIMS/CIMS)                      |
| Labs                | 11             | pending   | partner agreements                            |
| ABDM / ABHA         | 14             | pending   | sandbox access, certification                 |

## WhatsApp

`WhatsApp` in `packages/adapters/src/whatsapp`: `send` a text, up to 3 buttons, a list of up to 10 rows, a PDF or picture, or an approved template; `subscribe` to what patients send and to delivery, reading and failure. `send` rejects with `unreachable` (try again), `window_closed` (over 24 hours since the patient wrote: templates only) or `invalid`; failure may also arrive later as an event. Events are given again until handled, so handlers must be idempotent.

- **Simulator** (`simulator.ts`): keeps every conversation in memory (forgotten on restart). A phone can have signal, none, or no WhatsApp, and the clinic's internet can be down. Given only with demo data, and worked from the on-screen phone at `#/phone` (RUNBOOK). **No real clinic has WhatsApp yet**, and nothing in the product sends or answers messages yet (8.2, 8.3).
- **Limits and rules** are written from memory of Meta's Cloud API, **not checked against its current documents**.
- **Go live (16.3):** business account, number and sender name; approve each template in each language; write the real adapter (Cloud API) with its token from the environment and a timeout. Incoming messages need a public HTTPS webhook, so they arrive at the cloud, never the hub (D107): verify Meta's signature, store before answering, download media at once. The real API takes no idempotency key, so a send retried after a lost answer can arrive twice. Confirm the limits, the 24-hour rule and current India prices.

## Payments (UPI)

`UpiGateway` in `packages/adapters/src/upi`: `create` makes the QR link for an amount under our reference; `check` says whether it was paid, how much, and the bank's transaction number.

- **Simulator** (`simulator.ts`): says paid five seconds after the code is made. Moves no money. Used **only with demo data**, so it can never confirm a real clinic's payment; it forgets on restart.
- **No gateway** (every real clinic today): the code comes from the branch's UPI ID and each UPI payment is “to verify” (D097). Cash and card are only recorded; no card terminal is connected.
- **Demo:** `sahyadri.demo@example` belongs to no bank, so a real phone cannot pay it.
- **Go live (16.2):** pick a gateway with dynamic QR, complete KYC, write the adapter with a timeout of a few seconds on `check` (it is asked while the payment is being recorded), keep keys in the hub's environment, and pay ₹1 from a real phone. Before that, have the owner scan a code made from their own UPI ID and confirm the name shown. Webhooks, settlement matching and gateway refunds are not built: a UPI or card refund is sent from the clinic’s own app or terminal and only recorded (D099).

## Hub certificates

No account or key: each hub is its own authority (D050). Not replaced by a simulator, but **real devices are stood in for** by browsers on the build computer; see 16.1b in STATUS.md.

## Hub updates

`ReleaseFeed` in `packages/adapters/src/releases`: the latest signed description per platform, and the archive it names. The simulator is a folder (`CLINICKEL_UPDATE_URL=file:///...`); plain HTTP is accepted only from the same computer. **No real feed or publisher key exists.**

Go live (16.1): make the key (`release keygen`, RUNBOOK) and keep the private half offline; host the feed over HTTPS (any static file host, without redirects); build one release per platform on that platform; install hubs with `--update-url` and `--update-key`. Code-signing and notarising the installer for macOS and Windows would need developer accounts and is not done.

## Cloud (hub to cloud sync)

Our own server, so no outside account. Tests run the cloud in the same process or on this computer; **no hosted cloud exists** (16.1), and sync has not run over a real internet link.

## Public pages

No account or key. A hub with demo data serves them in the cloud's place; **no hosted cloud exists**, so a patient's phone cannot reach them yet. Go live (16.1): host the cloud over HTTPS, and check the door's code from a phone on mobile data. Booking codes go through the SMS adapter and need their own DLT template (16.2).

## Speech for the waiting room

The browser's `speechSynthesis` on the display; no account or key. Which voices exist depends on the device: Hindi often needs a language pack, and the screen says when one is missing. Browser tests use a stand-in that records what would be said (`e2e/tv.spec.ts`). **No real voice or TV has been listened to.** Go live (16.1): on the actual display device, install Hindi and English voices, turn on sound, call a token with the internet disconnected, and have a native speaker check the words.

## Insurance

No integration and no adapter: nothing is sent to an insurer or TPA (D104). The claim form is our own and is printed through the browser. No insurer has seen or accepted it, and no real printer has been tried. Cashless claims would need an insurer or TPA agreement.

## Bill printing

No integration: A4 and thermal bills go through the browser's print dialog (D105), so a thermal printer needs its ordinary system driver. Nothing talks ESC/POS, cuts paper or opens a drawer. **No real A4 or thermal printer has been tried**; 80 mm and 58 mm rolls, the paper size chosen in the dialog and the ₹ sign need checking on the clinic's own printer at go live (16.1).

## Prescription printing and PDF

No integration: the signed prescription goes through the browser's print dialog, which also saves it as a PDF, so there is nothing to simulate. Browser tests stand in for the dialog and make a PDF from the print layout in Chromium. No real printer has been tried. Signing is not a digital signature: no certificate provider is connected.

## Certificate checking

No outside account: the QR code is drawn by our own code and checked on our own public page, so it has the same limit as "Public pages": **no hosted cloud exists**, and a code printed by a real clinic cannot be checked until one does. A hub with no cloud prints without a code. Before a live clinic: fix the cloud's address for good, as printed codes carry it; scan a printed sheet with a phone; have the wording of all three documents checked by a doctor (and the certificate format against the state medical council's).

## Child growth references

Not a service: WHO numbers bundled in the code, so they need no internet, account or adapter. `packages/core/src/vitals/growth-data.ts` was generated from `data-raw/growthstandards` in the WHO's `anthro` and `anthroplus` packages (github.com/WorldHealthOrganization, fetched 2027-01-02): columns sex, age, L, M, S; those packages are GPL-3, and only the published figures were taken. **Before a live clinic:** the owner should confirm the WHO's terms allow this use, and a paediatrician should check a few placements against the printed WHO charts.

## AI reading (Claude)

`PageReader.read({ image, width, height })` in `packages/adapters/src/reader` returns each item with its certainty and box in pixels. The request carries the picture and its size, no names or identifiers (the paper itself may show them). Failures: `unreachable` (connection, 429, 5xx) is tried again; `refused`, `unusable` and `rejected` (wrong key, no credit, bad request) are recorded and shown.

- **Simulator** (`demo.ts`): answers every photo with one invented reading, matching the page seeded for the demo clinic. Used only with demo data on and no key, and only for the demo clinic.
- **Real** (`claude.ts`, `claude-opus-5-6`): used whenever `CLINICKEL_CLAUDE_API_KEY` is set. **Never yet called with a real key**; its tests use a stand-in client.
  `SpokenReader.read(transcript)` (D091) picks the medicines out of a dictation with the same key. The request carries only the words (which may name the patient). Its simulator (`spoken-demo.ts`) knows only the two medicines of the speech simulator's recording and gives those named in the words. **The real one has never been called.**

- **To go live:** create a Claude Console account, agree the data terms (30-day retention for this model) and take advice on patient consent; set the key in the server's environment (`hub.env` on a hub, again after restoring one) and restart; then measure real, consented pages with the accuracy scorecard (TESTING "Accuracy scorecard").

## Speech (dictation)

`Transcriber.transcribe({ audio, type })` in `packages/adapters/src/speech`: one clip of up to 30 seconds, answered with its words. The request carries only the sound (which may name the patient). `unreachable` (connection, 429, 5xx) is tried again by the device; `rejected` (wrong key, no credit) and `unusable` are shown.

- **Simulator** (`demo.ts`): answers every clip with one invented Hindi and English note. Only with demo data on and no key, and only for the demo clinic.
- **Sarvam** (`sarvam.ts`): used whenever `CLINICKEL_SARVAM_API_KEY` is set. **Never yet called with a real key**; written from its API reference (read 2027-01-02). Browser recordings are WebM or MP4, which it lists by name; not tried.
- **Deepgram** (`deepgram.ts`): only a bake-off candidate (`CLINICKEL_DEEPGRAM_API_KEY`), asked with `mip_opt_out`. Also never called; whether its `multi` mode does well on Hindi is for the bake-off to show.
- **To go live:** get both keys; record the sentences and run the bake-off (TESTING); record the result here and in DECISIONS (D090); read the chosen provider's data and retention terms (none found on Sarvam's API pages) and take advice on patient consent; set the key in `hub.env` and restart.

## Token printer

No integration: the slip goes through the browser's print dialog, so any installed printer works and there is nothing to simulate. Browser tests stand in for the dialog. No real printer has been tried. Printing without the dialog would need the browser's kiosk printing or a local print service.

## Drug database

`DrugCatalogue` in `packages/adapters/src/drugs`: a name, whether it is demonstration data, and `medicines()` (brand, salts with strengths, form, a stable ID). The server indexes it once in memory (D074). The simulator is about 120 entries of real salt names under invented brands, unchecked by anyone qualified. It is used only with demo data on, and only for the demo clinic, so a live clinic sees only the medicines it added.

`safety()` gives the date of last update, each salt with its other spellings and classes, the classes (whether two are a duplicate, whether an allergy covers the group), interactions and cross-allergies (D077). The simulator's facts (`demo-safety.ts`) are a handful of well known ones, far from complete, with notes in English only, and dated today. **To go live** a licensed database must supply both methods, be kept updated (older than 180 days reads "Not checked"; the server loads it once, so restart after an update), and be validated against known cases (16.4).

Go live: license a database; add an adapter that reads a copy kept on the hub, so that search works with no internet; set `demonstration: false`; map its forms to `MEDICINE_FORMS`. Measure memory and search time on a reception PC with the full set. A clinic medicine that the database also has is shown once.

## SMS

`Sms.send({ to, text })` in `packages/adapters/src/sms`; used for sign-in and booking codes and late-doctor alerts. The simulator keeps the last 50 messages in memory, can be set offline, and with demo data on is readable at `GET /api/dev/messages`. `main.ts` uses it always, so **real staff cannot receive a code yet**.

Go live (16.2): choose a provider; in India register the sender ID and message template under TRAI's DLT rules; add a real adapter with its key from the environment; reject when the provider cannot be reached, so the screen says the code was not sent. A hub needs internet for this; PINs and authenticator codes do not. Late-doctor alerts (D069) are retried while the adapter rejects, so the real one must reject unless the provider accepted the message, and must time out. They need their own DLT templates in English and Hindi (wording in `core/queue/delay.ts`); Hindi is sent as Unicode and costs more per text.

## Tally and GST

No adapter, account or key: the clinic downloads files (D103) and imports them itself. The XML follows Tally's `Import Data` envelope and is checked by our tests only; **it has not been imported into TallyPrime or Tally.ERP 9**. Before go-live, import the demo files into a trial company: ledgers, then vouchers; check the totals; import the vouchers again to see that nothing is doubled; try a vendor name in Devanagari (the files are UTF-8). A payment or expense struck off after its period was imported is left out of a new file but stays in Tally: the accountant removes it there. Nothing is sent to the GST portal.
