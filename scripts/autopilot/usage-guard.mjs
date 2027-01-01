#!/usr/bin/env node
// Pauses the runner when the session limit is nearly used up. Exits with the runner.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { sessionUsage } from './usage.mjs';

const threshold = Number(process.env.AUTOPILOT_PAUSE_AT ?? 0.9);
const logs = join(process.cwd(), '.autopilot/logs');
const lock = join(process.cwd(), '.autopilot/lock');

function runnerAlive() {
  if (!existsSync(lock)) return false;
  try {
    process.kill(Number(readFileSync(lock, 'utf8')), 0);
    return true;
  } catch {
    return false;
  }
}

function currentUsage() {
  const recent = (existsSync(logs) ? readdirSync(logs) : [])
    .map((name) => join(logs, name))
    .filter((path) => Date.now() - statSync(path).mtimeMs < 5 * 3_600_000);
  return Math.max(0, ...recent.map((path) => sessionUsage(readFileSync(path, 'utf8'))));
}

const log = (message) => console.log(`${new Date().toISOString()} ${message}`);

async function main() {
  const wait = () => new Promise((r) => setTimeout(r, 5_000));
  for (let i = 0; i < 6 && !runnerAlive(); i += 1) await wait(); // the runner may still be starting
  while (runnerAlive()) {
    const used = currentUsage();
    if (used >= threshold) {
      log(`Session limit ${Math.round(used * 100)}% used: pausing the autopilot.`);
      execFileSync('scripts/autopilot.sh', ['--pause'], { stdio: 'inherit' });
      return;
    }
    await wait();
  }
}

main();
