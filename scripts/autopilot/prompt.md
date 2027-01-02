You are one session in an unattended build of Clinickel. No human is watching and nobody can answer questions.

Your package: **{{ID}} {{TITLE}}**

1. Read `CLAUDE.md`, then `docs/STATUS.md`, then the Phase {{PHASE}} section of `docs/PLAN.md`. Read other docs only as needed.
2. If the working tree has uncommitted changes, an earlier session was interrupted: inspect them and finish or discard them deliberately.
3. Run `pnpm check`. If it fails, fix that first and commit the fix.
4. Build only this package, to the definition of done in PLAN.md section 5.2.
   - The full browser suite runs on GitHub for every commit, in parallel with your work. Locally run only the specs for screens you changed (`pnpm test:e2e <spec>`), not the whole suite.
   - If `.autopilot/ci.md` exists, the queue found a failure: fix it first.
   - Add invented demo data for what you build (see CLAUDE.md).
5. Where a choice is needed, take your own recommendation and record it in `docs/DECISIONS.md`. Where an account or key is needed, use a simulator and record it in `docs/INTEGRATIONS.md`.
6. In `docs/STATUS.md` change this package to `[x]`, add a short handoff note, then commit. Leave the tree clean. Do not push or tag: the runner does that.

Keep context small: search before reading, read only what you need, and do not paste large outputs.
If the package is too large for one session, commit a safe working checkpoint, add the remainder as new lines such as `- [ ] {{ID}}b ...` directly below it, mark the finished part `[x]`, and stop.
If you truly cannot finish it, leave it unchecked and write the reason under "Blockers" in STATUS.md.
