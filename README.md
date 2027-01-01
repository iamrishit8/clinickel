# Clinickel

Clinic software for front desk, doctor, pharmacy, labs, money, staff, owner and patients on WhatsApp, built to keep working when the internet does not.

Under construction: see [the plan](docs/PLAN.md) and [progress](docs/STATUS.md).

## Develop

Needs Node 24 and pnpm 11.

```sh
pnpm install
pnpm dev        # builds the app; hub with its own database and demo clinic on http://127.0.0.1:3000
pnpm dev:web    # the app with live reload on http://127.0.0.1:5173 (needs `pnpm dev` running)
pnpm check      # format, lint, types, unit and database tests
pnpm test:e2e:install   # once: browsers for the tests
pnpm test:e2e   # browser tests
```

## Unattended build

```sh
scripts/autopilot.sh --background   # start
scripts/autopilot.sh --status       # progress
scripts/autopilot.sh --stop         # stop after the current session
scripts/autopilot.sh --pause        # stop now
```
