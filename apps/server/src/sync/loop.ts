/** Keeps a hub in step: a round, a pause, and again, for as long as the hub runs. */
import type { Database } from '@clinickel/db';
import type { Logger } from '../logger.ts';
import { describeError } from '../redact.ts';
import { syncOnce, type CloudLink } from './exchange.ts';

export interface SyncLoopOptions {
  database: Database;
  clinicId: string;
  cloud: CloudLink;
  logger: Logger;
  intervalMs?: number;
}

export function startSync({
  database,
  clinicId,
  cloud,
  logger,
  intervalMs = 15_000,
}: SyncLoopOptions) {
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  // Undefined until the first round has ended.
  let failing: boolean | undefined;
  let held = 0;
  let round: Promise<void>;

  async function run() {
    try {
      const result = await syncOnce(database, clinicId, cloud);
      // Said once, at the start and after each break.
      if (failing !== false) logger.info('synced with the cloud');
      failing = false;
      if (result.held !== held && result.held > 0) {
        logger.warn('changes held back from sync', { held: result.held });
      }
      held = result.held;
    } catch (error) {
      // Being offline is normal, so say it once and not every round.
      if (!failing && !stopped) logger.warn('sync with the cloud failed', describeError(error));
      failing = true;
    }
    if (!stopped) timer = setTimeout(() => (round = run()), intervalMs);
  }

  round = run();
  return {
    /** Waits for the round in hand, which must end before the database closes. */
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await round;
    },
  };
}
