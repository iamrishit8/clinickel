// Lets the helper processes stop when the runner does.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function runnerAlive(root = process.cwd()) {
  const lock = join(root, '.autopilot/lock');
  if (!existsSync(lock)) return false;
  try {
    process.kill(Number(readFileSync(lock, 'utf8')), 0);
    return true;
  } catch {
    return false;
  }
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
