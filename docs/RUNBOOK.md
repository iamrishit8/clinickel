# Runbook

## Unattended build

- Start: `scripts/autopilot.sh --background`. The Mac must stay powered, open and online.
- Watch: `tail -f .autopilot/runner.log`; session transcripts are in `.autopilot/logs/`.
- Stop: `scripts/autopilot.sh --stop`.
- Blocked package: read "Blockers" in STATUS.md and the log, fix the cause, reset its mark to `[ ]`, delete `.autopilot/state.json`, restart.
- "not signed in": run the CLI once and `/login`.

Deployment, restore and hub support are added in phases 3, 15 and 16.
