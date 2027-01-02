/**
 * Trying a staged release, and going back. The database is copied while stopped, and the new
 * release first runs on a port of its own, reachable from this computer only and with sync off:
 * no browser or device finds it, so nothing is written that going back could lose.
 */
import { cp, rename, rm, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { join } from 'node:path';
import { writeState, type HubState, type Layout, type Settings } from './layout.ts';
import { run } from './run.ts';
import { runtimeOf, startServer, type ServerProcess } from './server-process.ts';

export interface TrialTimings {
  /** For the new release to say it is ready, migrations included. */
  readyMs: number;
  /** And then to stay up. */
  steadyMs: number;
  pollMs: number;
}

export const TRIAL_TIMINGS: TrialTimings = { readyMs: 5 * 60_000, steadyMs: 20_000, pollMs: 1000 };

export interface Context {
  at: Layout;
  /** The environment a server of this release runs with. */
  env: (version: string) => Settings;
  output: (text: string) => void;
  log: (event: string, fields?: object) => void;
  timings: TrialTimings;
  /** The computer is shutting down: give up the trial and try another time. */
  signal?: AbortSignal;
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** A server that was killed leaves its database running; it must be stopped before copying. */
export async function stopDatabase(at: Layout, version: string): Promise<void> {
  if (!existsSync(join(at.database, 'postmaster.pid'))) return;
  const release = at.release(version);
  await run(runtimeOf(release), [join(release, 'hub', 'cli.mjs'), 'stop-database', at.data]);
}

async function copyWhole(from: string, to: string): Promise<void> {
  const partial = `${to}.partial`;
  await rm(partial, { recursive: true, force: true });
  await cp(from, partial, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true });
  await rm(to, { recursive: true, force: true });
  await rename(partial, to);
}

async function unusedPort(): Promise<string> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  return String(port);
}

async function ready(port: string): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health/ready`, {
      signal: AbortSignal.timeout(5000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** One slow answer must not condemn a good release, which is never tried again. */
const LAST_LOOKS = 3;

async function stillReady(server: ServerProcess, port: string, pollMs: number): Promise<boolean> {
  for (let look = 1; server.running(); look += 1) {
    if (await ready(port)) return server.running();
    if (look === LAST_LOOKS) break;
    await Promise.race([wait(pollMs), server.exited]);
  }
  return false;
}

async function proves(context: Context, version: string): Promise<boolean> {
  const { at, timings } = context;
  const port = await unusedPort();
  const server = startServer(
    at.release(version),
    {
      ...context.env(version),
      CLINICKEL_HOST: '127.0.0.1',
      CLINICKEL_PORT: port,
      CLINICKEL_HTTPS_PORT: '0',
      CLINICKEL_CLOUD_URL: '',
      CLINICKEL_SYNC_KEY: '',
      CLINICKEL_BACKUP_KEY: '',
    },
    context.output,
  );
  try {
    const deadline = Date.now() + timings.readyMs;
    while (server.running() && Date.now() < deadline && !context.signal?.aborted) {
      if (await ready(port)) {
        await Promise.race([wait(timings.steadyMs), server.exited]);
        if (await stillReady(server, port, timings.pollMs)) return true;
        context.log('trial failed', { why: server.running() ? 'stopped answering' : 'ended' });
        return false;
      }
      await Promise.race([wait(timings.pollMs), server.exited]);
    }
    context.log('trial failed', { why: server.running() ? 'not ready' : 'ended' });
    return false;
  } finally {
    await server.stop();
  }
}

/**
 * Safe to run again if a power cut stops it part way. `failed` marks the version as one not to
 * try again; a trial that was merely interrupted is fetched and tried another time.
 */
export async function rollBack(
  context: Context,
  state: HubState,
  { failed }: { failed: boolean },
): Promise<HubState> {
  const { at } = context;
  const { trial, ...rest } = state;
  if (!trial) return state;
  await stopDatabase(at, trial.to);
  // No snapshot means the hub had no database yet, or the trial never started.
  if (await stat(at.snapshot).catch(() => false)) await copyWhole(at.snapshot, at.database);
  const restored: HubState = {
    ...rest,
    current: trial.from,
    staged: undefined,
    bad: failed ? [...new Set([...state.bad, trial.to])] : state.bad,
  };
  await writeState(at, restored);
  await rm(at.snapshot, { recursive: true, force: true });
  await rm(at.release(trial.to), { recursive: true, force: true });
  context.log('update rolled back', { version: trial.to, running: trial.from });
  return restored;
}

/** The server must be stopped. Returns the state to run from, new release or old. */
export async function applyStaged(context: Context, state: HubState): Promise<HubState> {
  const { at } = context;
  const to = state.staged;
  if (!to) return state;
  try {
    await stopDatabase(at, state.current);
    await rm(at.snapshot, { recursive: true, force: true });
    if (await stat(at.database).catch(() => false)) await copyWhole(at.database, at.snapshot);
  } catch (error) {
    // A full disk, say. The clinic's server matters more than the update.
    context.log('update put off', { error: error instanceof Error ? error.name : 'unknown' });
    await rm(`${at.snapshot}.partial`, { recursive: true, force: true });
    const waiting: HubState = { ...state, staged: undefined };
    await writeState(at, waiting);
    return waiting;
  }
  const trying: HubState = { ...state, current: to, trial: { from: state.current, to } };
  await writeState(at, trying);
  context.log('trying update', { version: to });

  if (!(await proves(context, to))) {
    return rollBack(context, trying, { failed: !context.signal?.aborted });
  }

  const updated: HubState = {
    current: to,
    previous: state.current,
    staged: undefined,
    trial: undefined,
    bad: state.bad,
  };
  await writeState(at, updated);
  await rm(at.snapshot, { recursive: true, force: true });
  if (state.previous) await rm(at.release(state.previous), { recursive: true, force: true });
  context.log('updated', { version: to });
  return updated;
}
