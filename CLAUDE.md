# Clinickel

Offline-first software for Indian outpatient clinics. Plan: `docs/PLAN.md`. Progress: `docs/STATUS.md`.

## Git (strict)

- **Never add Claude or any AI as co-author or contributor.** No `Co-Authored-By`, no "Generated with" line, in commits, tags or pull requests. A hook rejects them; do not bypass hooks.
- One commit per feature, Conventional Commits (`feat(queue): add elderly priority`).
- Work on `main`. Never force-push. The autopilot runner pushes at the end of each phase.
- The repository is public: no secrets, no real patient data, no personal details.

## Safety rules for the product

1. AI output is a draft until a doctor signs it.
2. Never claim a safety check that did not run: show "Not checked".
3. Signed clinical records are never edited, only versioned. Stock and money are ledgers.
4. Every outside service sits behind an adapter in `packages/adapters` with a working simulator.
5. A feature is not done until its offline behaviour is defined and tested.
6. Every clinic-owned table has Postgres row-level security.

## Code

- TypeScript strict. Small modules, one responsibility each; import packages only through their public entry.
- `packages/core` holds business rules and imports no framework, database or adapter.
- Validate input at boundaries with Zod. Each write: validate, authorise, apply rule, save, audit and outbox in one transaction.
- Write tests with the code. `pnpm check` must pass before every commit. When a browser could see the change, run the affected specs; the full browser suite runs on GitHub for each commit (`ci-queue` branch) and must be green at the phase review.
- **Demo data:** every feature adds invented data to the demo seed (`packages/db/src/seed`), so it can be tried at once. It loads only with `CLINICKEL_SEED_DEMO`, never in the cloud, and tests must not depend on more of it than they need. All of it is removed before shipping (package 16.8).
- Use stable library releases. TypeScript stays below 6.1 while typescript-eslint requires it.

## Working in a session

Do one package from `docs/STATUS.md`, keep context small, update the docs it affects, leave the tree clean.

## Documents

`docs/`: PLAN, STATUS, DECISIONS (add an entry for every significant choice), ARCHITECTURE, FLOW, DESIGN, SECURITY, INTEGRATIONS, TESTING, RUNBOOK.
