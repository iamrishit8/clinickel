# Flows

Journeys and state diagrams are added by the phase that builds them.

## Signing in

```mermaid
flowchart TD
  A[Sign-in screen] -->|mobile number| B[Code by text]
  B -->|more than one clinic| C[Choose clinic] --> D
  B -->|correct| D[Signed in, device remembered]
  A -->|used this device before| E[Own PIN] --> D
  E -->|5 wrong tries| B
  D -->|owner| F{Authenticator entered?}
  F -->|no| G[Other roles only] -->|code from app| H[Owner actions unlocked]
  F -->|yes| H
  D -->|switch person| A
  D -->|idle 12 h, signed out remotely or deactivated| A
```

With the hub out of reach the app goes on showing who was signed in, and signing out takes effect at once and is sent when the hub returns. With the internet down but the hub up, PINs and authenticator codes work; a new code by text does not.

## Appointment

```mermaid
stateDiagram-v2
  [*] --> booked : phone, desk or online
  booked --> booked : moved
  booked --> cancelled : patient, clinic or mistake
  booked --> no_show : once its time has come
  no_show --> booked : they did come
  booked --> attended : given a token
  no_show --> attended : came after all
  attended --> booked : left without being seen
  cancelled --> [*]
```

## Token

```mermaid
stateDiagram-v2
  [*] --> waiting : checked in, number given
  waiting --> vitals
  vitals --> ready : vitals done
  ready --> consulting
  waiting --> consulting : vitals skipped
  vitals --> consulting
  consulting --> done
  done --> [*]
  waiting --> left
  vitals --> left
  ready --> left
```

Mistakes are put right one step back: `vitals` to `waiting`, `ready` to `vitals`, `consulting` to `ready`, `done` to `consulting`, `left` to `waiting`.

Who is called next: emergencies first; then by token number, except that a patient aged 60 or over may go ahead, followed by whoever came first before another does. An emergency or elderly mark can be set or removed, with a reason, until the patient goes in.

## Late-doctor text

```mermaid
stateDiagram-v2
  [*] --> queued : alert sent, patient agreed to messages
  [*] --> not_sent : no agreement, phone them
  queued --> sent : handed to the message service
  queued --> not_sent : too late, replaced, arrived or cancelled, agreement withdrawn
```

## Paper or dictation to the record

```mermaid
stateDiagram-v2
  [*] --> Taken: photo or recording
  Taken --> Waiting: hub or internet away
  Waiting --> Draft: read or written out
  Taken --> Draft: read or written out
  Draft --> SetAside: page set aside
  Draft --> Unsigned: every part ticked, medicines counted
  Unsigned --> Signed: doctor signs
```

A draft is not part of the record. Dictated note text is checked and placed by section; dictated medicines are ticked like those from paper.

## Bill

```mermaid
flowchart LR
  A[Find patient] --> B[Choose items] --> C[Total and GST shown] --> D{Issue}
  D -->|price changed| C
  D -->|hub out of reach| C
  D -->|accepted| E[Numbered bill, never edited]
  C -->|discount over the limit| O[Ask the owner]
  O -->|approved: desk issues it that day| E
  O -->|refused| C
  E --> F[Take payment: cash, UPI, card, advance, or a mix]
  F -->|gateway confirms UPI| G[Received]
  F -->|not confirmed| H[To verify]
  H -->|money arrived| G
  H -->|did not arrive| I[Due again]
  E -->|still owed| J[Dues list]
  E -->|owner, with a reason| K[Credit note: owes nothing]
  K --> L[Money paid is held for the patient]
  L --> M[Pays another bill, or is given back]
  F -->|typed wrongly| N[Owner or accountant strikes it off]
```

```mermaid
flowchart LR
  A[Start of day: record opening cash] -->|differs from what was left| R[Say why]
  A --> B[Cash payments and cash given back]
  B --> P[Cash paid for expenses] --> C[Count the drawer]
  C -->|matches| D[Day matched]
  C -->|differs| E[Say why, then recorded]
  D -->|entries change later| F[Shown on that day]
```

```mermaid
flowchart LR
  A[Expense or vendor's bill] -->|no vendor| B[Paid in full now]
  A -->|vendor| C[Paid now, in part or later]
  C --> D[Owed to vendors]
  D --> E[Pay]
  B -->|cash| F[Comes out of the drawer]
  E -->|cash| F
  A -->|typed wrongly| G[Strike off payments, then the expense]
```

```mermaid
flowchart LR
  A[Owner or accountant picks a period] --> B[GST figures from the ledgers]
  B --> C[CSV tables to the accountant]
  A --> D[Tally ledgers file] --> E[Tally vouchers file] --> F[Imported in Tally by hand]
```

## Insurance claim

```mermaid
flowchart LR
  A[Desk records the policy] --> B[Prepare a claim from bills]
  B --> C[Doctor attaches diagnosis and signed papers]
  C --> D[Print the pack] --> E[Patient or desk hands it over]
  B --> D
  E --> F[Submitted] --> G{Insurer}
  G -->|question| F
  G -->|approved| H[Paid]
  G -->|rejected| I[Bills free to claim again]
```

## Build loop

```mermaid
flowchart TD
  A[Read STATUS.md] --> B{Next action}
  B -->|package| C[Fresh session]
  C -->|done and committed| A
  C -->|usage limit| D[Wait for reset] --> A
  C -->|3 failures| E[Mark blocked] --> A
  B -->|phase complete| F[Verify, tag, push] --> A
  F -->|verification fails| H[Repair session] --> A
  F -->|remote unreachable| I[Wait and retry] --> A
  B -->|nothing left| G[Stop]
```

A blocker in phases 0-3 stops the run, as does a phase that still fails after three repairs. A blocker in a later phase skips the rest of that phase.
