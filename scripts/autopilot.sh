#!/bin/sh
# Usage: scripts/autopilot.sh [--background | --stop | --pause | --status]
cd "$(dirname "$0")/.." || exit 1
mkdir -p .autopilot/logs

case "$1" in
  --stop)
    touch .autopilot/stop
    echo "The runner will stop after the current session." ;;
  --pause)
    # Stops now, including the running session. Unfinished files stay for the next session.
    if [ -f .autopilot/lock ] && kill "$(cat .autopilot/lock)" 2>/dev/null; then
      echo "Paused."
    else
      echo "Not running"
    fi ;;
  --status)
    if [ -f .autopilot/lock ] && kill -0 "$(cat .autopilot/lock)" 2>/dev/null; then
      echo "Running (pid $(cat .autopilot/lock))"
    else
      echo "Not running"
    fi
    tail -n 15 .autopilot/runner.log 2>/dev/null
    grep -cE '^- \[x\]' docs/STATUS.md | sed 's/$/ packages done/' ;;
  --background)
    # caffeinate keeps the Mac awake while the runner lives.
    nohup caffeinate -is node scripts/autopilot/run.mjs >>.autopilot/runner.log 2>&1 &
    # Pauses the runner at 90% of the session limit (AUTOPILOT_PAUSE_AT).
    nohup node scripts/autopilot/usage-guard.mjs >>.autopilot/runner.log 2>&1 &
    # Runs the full tests of each commit on GitHub while the next package is built.
    nohup node scripts/autopilot/ci-queue.mjs >>.autopilot/runner.log 2>&1 &
    echo "Started. Follow with: tail -f .autopilot/runner.log" ;;
  *)
    exec caffeinate -is node scripts/autopilot/run.mjs ;;
esac
