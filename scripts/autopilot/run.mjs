#!/usr/bin/env node
// The autopilot loop: one fresh session per work package, then verify and push each phase.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { classify } from './limits.mjs';
import { findClaude, runSession, sessionArgs } from './session.mjs';
import { nextAction, parseStatus, setState } from './status.mjs';

const root = process.cwd();
const stateDir = join(root, '.autopilot');
const statusPath = join(root, 'docs/STATUS.md');
const stopFile = join(stateDir, 'stop');
const lockFile = join(stateDir, 'lock');
const stateFile = join(stateDir, 'state.json');

const config = {
  model: process.env.AUTOPILOT_MODEL ?? 'sonnet',
  maxAttempts: 3,
  maxSessionsPerPackage: 6,
  timeoutMs: Number(process.env.AUTOPILOT_TIMEOUT_MIN ?? 90) * 60_000,
  minFreeGb: Number(process.env.AUTOPILOT_MIN_FREE_GB ?? 4),
  verify:
    process.env.AUTOPILOT_VERIFY ??
    'pnpm install --frozen-lockfile && pnpm check && pnpm test:e2e:install && pnpm test:e2e',
};

const log = (message) => console.log(`${new Date().toISOString()} ${message}`);
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const readStatus = () => readFileSync(statusPath, 'utf8');
const head = () => git('rev-parse', 'HEAD');
const isClean = () => git('status', '--porcelain') === '';

async function sleepUntil(target) {
  // AUTOPILOT_MAX_WAIT_MS exists so tests need not sit through a real limit.
  const time = Math.min(target, Date.now() + Number(process.env.AUTOPILOT_MAX_WAIT_MS ?? Infinity));
  while (Date.now() < time && !existsSync(stopFile)) {
    await new Promise((r) => setTimeout(r, Math.min(15_000, time - Date.now())));
  }
}

function acquireLock() {
  mkdirSync(join(stateDir, 'logs'), { recursive: true });
  if (existsSync(lockFile)) {
    const pid = Number(readFileSync(lockFile, 'utf8'));
    try {
      process.kill(pid, 0);
      throw new Error(`Autopilot is already running (pid ${pid}).`);
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
  writeFileSync(lockFile, String(process.pid));
  process.on('exit', () => rmSync(lockFile, { force: true }));
}

const loadState = () => (existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {});
const saveState = (state) => writeFileSync(stateFile, JSON.stringify(state, null, 2));

/** A phase counts as pushed once its tag exists on the remote. */
function pushedPhases() {
  const refs = git('ls-remote', '--tags', 'origin');
  return new Set([...refs.matchAll(/refs\/tags\/phase-(\d+)/g)].map((m) => Number(m[1])));
}

function commitStatus(id, state, message) {
  writeFileSync(statusPath, setState(readStatus(), id, state));
  git('add', 'docs/STATUS.md');
  git('commit', '-m', message, '--', 'docs/STATUS.md');
}

function pushPhase(phase) {
  log(`Phase ${phase}: verifying before push`);
  if (!isClean()) throw new Error('Working tree is not clean; refusing to push.');
  execFileSync('/bin/sh', ['-c', config.verify], { cwd: root, stdio: 'inherit' });
  if (!git('tag', '--list', `phase-${phase}`)) {
    git('tag', '-a', `phase-${phase}`, '-m', `Phase ${phase} complete`);
  }
  git('push', 'origin', 'main', `refs/tags/phase-${phase}`);
  log(`Phase ${phase}: pushed`);
}

function promptFor(pkg) {
  const read = (name) => readFileSync(join(root, 'scripts/autopilot', name), 'utf8');
  const extra = pkg.id.endsWith('.R') ? `\n${read('review.md')}` : '';
  return (read('prompt.md') + extra)
    .replaceAll('{{ID}}', pkg.id)
    .replaceAll('{{TITLE}}', pkg.title)
    .replaceAll('{{PHASE}}', String(pkg.phase));
}

async function build(pkg, bin) {
  const state = loadState();
  const record = (state[pkg.id] ??= { attempts: 0, sessions: 0 });
  const before = head();
  log(`${pkg.id}: starting session ${record.sessions + 1} (${pkg.title})`);
  const logFile = join(stateDir, 'logs', `${pkg.id}-${Date.now()}.jsonl`);
  const run = await runSession({
    bin,
    args: sessionArgs(promptFor(pkg), config.model),
    cwd: root,
    logFile,
    timeoutMs: config.timeoutMs,
  });
  const outcome = classify(run.output, run.exitCode);
  const done = parseStatus(readStatus()).find((p) => p.id === pkg.id)?.state === 'done';

  if (done && head() !== before && isClean()) {
    log(`${pkg.id}: done`);
    return;
  }
  if (outcome.kind === 'limit' || outcome.kind === 'transient') {
    log(`${pkg.id}: ${outcome.kind}, resuming at ${new Date(outcome.resumeAt).toISOString()}`);
    await sleepUntil(outcome.resumeAt);
    return;
  }
  if (outcome.kind === 'auth')
    throw new Error('Claude Code is not signed in. Run `claude` and /login.');

  record.sessions += 1;
  if (head() === before) record.attempts += 1;
  saveState(state);
  log(`${pkg.id}: not finished (${outcome.kind}), see ${logFile}`);
  if (record.attempts >= config.maxAttempts || record.sessions >= config.maxSessionsPerPackage) {
    commitStatus(pkg.id, 'blocked', `chore(autopilot): mark ${pkg.id} blocked`);
    log(`${pkg.id}: marked blocked`);
  }
}

async function main() {
  acquireLock();
  rmSync(stopFile, { force: true });
  const bin = findClaude();
  log(`Autopilot started. model=${config.model} cli=${bin}`);

  while (!existsSync(stopFile)) {
    const { bavail, bsize } = statfsSync(root);
    if ((bavail * bsize) / 1e9 < config.minFreeGb) {
      log(`Less than ${config.minFreeGb} GB free. Waiting.`);
      await sleepUntil(Date.now() + 10 * 60_000);
      continue;
    }
    const action = nextAction(parseStatus(readStatus()), pushedPhases());
    if (action.type === 'build') await build(action.pkg, bin);
    else if (action.type === 'push') pushPhase(action.phase);
    else if (action.type === 'halt') {
      log(`Stopped: foundation package ${action.blocked.id} is blocked.`);
      process.exitCode = 1;
      return;
    } else {
      log(
        `All reachable work is finished. Blocked: ${action.blocked.map((p) => p.id).join(', ') || 'none'}`,
      );
      return;
    }
  }
  log('Stopped on request.');
}

main().catch((error) => {
  log(`Fatal: ${error.message}`);
  process.exitCode = 1;
});
