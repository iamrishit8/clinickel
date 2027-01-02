#!/usr/bin/env node
// Queues every new commit for the full test suite on GitHub, so development need not wait for it.
import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { failureNote } from './ci-report.mjs';
import { runnerAlive, sleep } from './runner-alive.mjs';

const BRANCH = 'ci-queue';
const NOTE = '.autopilot/ci.md';
const log = (message) => console.log(`${new Date().toISOString()} ${message}`);
const run = (bin, args) =>
  execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

let queued = '';
let reported = null;

function step() {
  const head = run('git', ['rev-parse', 'HEAD']);
  if (head !== queued) {
    run('git', ['push', '--quiet', 'origin', `${head}:refs/heads/${BRANCH}`]);
    queued = head;
    log(`Tests queued for ${head.slice(0, 7)}`);
  }
  const fields = 'headSha,conclusion,databaseId';
  const note = failureNote(
    JSON.parse(run('gh', ['run', 'list', '--branch', BRANCH, '--limit', '10', '--json', fields])),
  );
  if (note === reported) return;
  reported = note;
  if (note) writeFileSync(NOTE, note);
  else rmSync(NOTE, { force: true });
  log(note ? `Test queue failed: see ${NOTE}` : 'Test queue passing');
}

async function main() {
  for (let i = 0; i < 6 && !runnerAlive(); i += 1) await sleep(5_000); // may still be starting
  while (runnerAlive()) {
    try {
      step();
    } catch (error) {
      log(`Test queue: ${error.message.split('\n')[0]}`); // offline or GitHub down: try again
    }
    await sleep(60_000);
  }
}

main();
