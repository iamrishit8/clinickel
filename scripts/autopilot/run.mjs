#!/usr/bin/env node
// The autopilot loop: one fresh session per work package, then verify and push each phase.
// A push that cannot happen is retried; a phase that fails verification gets a repair session.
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

const RETRY_REMOTE_MS = 5 * 60_000;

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

/** Why the phase may not be pushed yet, or nothing if it may. */
function verify() {
  if (!isClean()) return 'the working tree has uncommitted changes.';
  try {
    execFileSync('/bin/sh', ['-c', config.verify], { cwd: root, stdio: 'inherit' });
  } catch {
    return 'the verification command failed.';
  }
  return isClean() ? undefined : 'verification leaves uncommitted changes behind.';
}

async function retryRemoteLater(problem) {
  log(`${problem}; retrying later`);
  await sleepUntil(Date.now() + RETRY_REMOTE_MS);
}

async function pushPhase(phase, bin) {
  log(`Phase ${phase}: verifying before push`);
  const reason = verify();
  if (reason) return repair(phase, reason, bin);
  // Forced only locally: a tag left by a push that failed may point at an older commit.
  git('tag', '-f', '-a', `phase-${phase}`, '-m', `Phase ${phase} complete`);
  try {
    // Both or neither: the tag on the remote is what marks the phase as pushed.
    git('push', '--atomic', 'origin', 'main', `refs/tags/phase-${phase}`);
  } catch {
    return retryRemoteLater(`Phase ${phase}: push failed`);
  }
  log(`Phase ${phase}: pushed`);
}

function promptFrom(names, values) {
  const read = (name) => readFileSync(join(root, 'scripts/autopilot', name), 'utf8');
  return names
    .map(read)
    .join('\n')
    .replace(/\{\{(\w+)\}\}/g, (_match, key) => values[key]);
}

/** Runs one session. A limit or a passing fault is waited out here. */
async function session(label, prompt, bin) {
  const logFile = join(stateDir, 'logs', `${label}-${Date.now()}.jsonl`);
  const run = await runSession({
    bin,
    args: sessionArgs(prompt, config.model),
    cwd: root,
    logFile,
    timeoutMs: config.timeoutMs,
  });
  return { ...classify(run.output, run.exitCode), logFile };
}

async function waitOut(label, outcome) {
  if (outcome.kind === 'auth')
    throw new Error('Claude Code is not signed in. Run `claude` and /login.');
  if (outcome.kind !== 'limit' && outcome.kind !== 'transient') return false;
  log(`${label}: ${outcome.kind}, resuming at ${new Date(outcome.resumeAt).toISOString()}`);
  await sleepUntil(outcome.resumeAt);
  return true;
}

async function repair(phase, reason, bin) {
  const label = `repair-${phase}`;
  const state = loadState();
  const record = (state[label] ??= { attempts: 0 });
  if (record.attempts >= config.maxAttempts) {
    throw new Error(`Phase ${phase} still fails after ${record.attempts} repairs: ${reason}`);
  }
  log(`Phase ${phase}: ${reason} Starting a repair session.`);
  const values = { PHASE: phase, REASON: reason, VERIFY: config.verify };
  const outcome = await session(label, promptFrom(['repair.md'], values), bin);
  if (await waitOut(label, outcome)) return;
  record.attempts += 1;
  saveState(state);
}

async function build(pkg, bin) {
  const state = loadState();
  const record = (state[pkg.id] ??= { attempts: 0, sessions: 0 });
  const before = head();
  log(`${pkg.id}: starting session ${record.sessions + 1} (${pkg.title})`);
  const names = pkg.id.endsWith('.R') ? ['prompt.md', 'review.md'] : ['prompt.md'];
  const values = { ID: pkg.id, TITLE: pkg.title, PHASE: pkg.phase };
  const outcome = await session(pkg.id, promptFrom(names, values), bin);
  const marked = parseStatus(readStatus()).find((p) => p.id === pkg.id)?.state === 'done';

  if (marked && head() !== before && isClean()) {
    log(`${pkg.id}: done`);
    return;
  }
  // Marked done but not committed: left that way, the package would never be taken up again.
  if (marked) writeFileSync(statusPath, setState(readStatus(), pkg.id, 'pending'));
  if (await waitOut(pkg.id, outcome)) return;

  record.sessions += 1;
  if (head() === before) record.attempts += 1;
  saveState(state);
  log(`${pkg.id}: not finished (${outcome.kind}), see ${outcome.logFile}`);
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
    let pushed;
    try {
      pushed = pushedPhases();
    } catch {
      await retryRemoteLater('Cannot reach the remote');
      continue;
    }
    const action = nextAction(parseStatus(readStatus()), pushed);
    if (action.type === 'build') await build(action.pkg, bin);
    else if (action.type === 'push') await pushPhase(action.phase, bin);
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
