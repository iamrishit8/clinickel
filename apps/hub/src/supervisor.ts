/**
 * What the computer starts at boot. Keeps the current release's server running, fetches newer
 * releases while it does, and tries them at a quiet hour. Updating needs internet; the rest not.
 */
import { readFile, rm, stat, writeFile } from 'node:fs/promises';
import { uptime } from 'node:os';
import { join } from 'node:path';
import { releaseFeed } from '@clinickel/adapters';
import { isNewer, layout, readSettings, readState, writeState, type Settings } from './layout.ts';
import { logFile } from './logfile.ts';
import { startServer, type ServerProcess } from './server-process.ts';
import { stageRelease } from './stage.ts';
import { applyStaged, rollBack, TRIAL_TIMINGS, type Context } from './update.ts';

export class AlreadyRunningError extends Error {
  override readonly name = 'AlreadyRunningError';
}

export const SUPERVISOR_TIMINGS = {
  ...TRIAL_TIMINGS,
  /** How often to look at whether anything is due. */
  tickMs: 60_000,
  firstCheckMs: 2 * 60_000,
  checkMs: 6 * 60 * 60_000,
  restartMs: 1000,
  maxRestartMs: 60_000,
};

/** Updates interrupt the clinic for a minute, so they wait for the night. */
export function quietHour(now: Date, from: number): boolean {
  return (now.getHours() - from + 24) % 24 < 3;
}

export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** The process that holds this hub, if one does. */
export async function holder(lock: string): Promise<number | undefined> {
  const pid = Number(await readFile(lock, 'utf8').catch(() => ''));
  // Written before this computer started, its number may now be another program's.
  const written = (await stat(lock).catch(() => undefined))?.mtimeMs ?? 0;
  if (written < Date.now() - uptime() * 1000 - 60_000) return undefined;
  return pid > 0 && pid !== process.pid && alive(pid) ? pid : undefined;
}

export async function supervise({
  root,
  signal,
  timings = SUPERVISOR_TIMINGS,
  now = () => new Date(),
}: {
  root: string;
  signal: AbortSignal;
  timings?: typeof SUPERVISOR_TIMINGS;
  now?: () => Date;
}): Promise<void> {
  const at = layout(root);
  if (await holder(at.lock)) throw new AlreadyRunningError('The hub is already running');
  await writeFile(at.lock, String(process.pid));

  const output = logFile(at.log);
  const log: Context['log'] = (event, fields = {}) =>
    output(`${JSON.stringify({ time: now().toISOString(), event, ...fields })}\n`);
  const settings: Settings = await readSettings(at);
  const env = (version: string): Settings => ({
    ...settings,
    CLINICKEL_MODE: 'hub',
    CLINICKEL_DATA_DIR: at.data,
    CLINICKEL_HUB_STATE: at.state,
    CLINICKEL_WEB_DIR: join(at.release(version), 'web'),
  });
  const context: Context = { at, env, output, log, timings, signal };

  const url = settings.CLINICKEL_UPDATE_URL;
  const publicKey = settings.CLINICKEL_UPDATE_PUBLIC_KEY;
  const hour = Number(settings.CLINICKEL_UPDATE_HOUR ?? 2);
  const aborted = new Promise<void>((done) => signal.addEventListener('abort', () => done()));
  const pause = async (ms: number, ...others: Promise<unknown>[]) => {
    let timer: NodeJS.Timeout | undefined;
    const slept = new Promise((done) => (timer = setTimeout(done, ms)));
    await Promise.race([slept, aborted, ...others]);
    clearTimeout(timer);
  };

  let server: ServerProcess | undefined;
  try {
    let state = await readState(at);
    if (state.trial) state = await rollBack(context, state, { failed: false });
    // Just started, and nobody is using the hub yet: the other quiet moment.
    if (state.staged) state = await applyStaged(context, state);

    let nextCheck = Date.now() + timings.firstCheckMs;
    let found: string | undefined;
    let checking = false;
    let restartAfter = timings.restartMs;
    let startedAt = 0;
    while (!signal.aborted) {
      if (!server?.running()) {
        if (server) {
          // Quick crashes are spaced further apart.
          const lasted = Date.now() - startedAt;
          restartAfter =
            lasted > 10 * timings.maxRestartMs
              ? timings.restartMs
              : Math.min(restartAfter * 2, timings.maxRestartMs);
          log('server ended, restarting', { inMs: restartAfter });
          await pause(restartAfter);
          if (signal.aborted) break;
        }
        server = startServer(at.release(state.current), env(state.current), output);
        startedAt = Date.now();
      }
      await pause(timings.tickMs, server.exited);
      if (signal.aborted) break;

      // A check that began before an update may report what is now in use.
      if (found && isNewer(found, state.current) && !state.bad.includes(found)) {
        if (state.staged) await rm(at.release(state.staged), { recursive: true, force: true });
        state = { ...state, staged: found };
        await writeState(at, state);
        log('update ready', { version: found });
      }
      found = undefined;
      // A check replaces the folder of the release it fetches, so an update never runs beside one.
      if (state.staged && !checking && quietHour(now(), hour)) {
        await server.stop();
        state = await applyStaged(context, state);
        server = undefined;
      }
      // Last, so that it is given the state as it now is.
      if (url && publicKey && !checking && Date.now() >= nextCheck) {
        checking = true;
        nextCheck = Date.now() + timings.checkMs;
        // Beside the loop, so that a slow download does not delay a restart.
        const current = state;
        // Started inside the chain, so that a bad address is logged and not thrown.
        Promise.resolve()
          .then(() => stageRelease({ at, state: current, feed: releaseFeed(url), publicKey }))
          .then((version) => (found = version ?? found))
          .catch((error: unknown) =>
            log('update check failed', { error: error instanceof Error ? error.name : 'unknown' }),
          )
          .finally(() => (checking = false));
      }
    }
  } finally {
    await server?.stop();
    await rm(at.lock, { force: true });
  }
}
