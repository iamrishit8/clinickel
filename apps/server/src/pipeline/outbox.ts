/** Acts on saved events, after the change that caused them has committed. */
import {
  lockPendingEvent,
  markEventProcessed,
  type Database,
  type OutboxEvent,
  type TenantTx,
} from '@clinickel/db';
import type { Logger } from '../logger.ts';
import { describeError } from '../redact.ts';

/**
 * Runs in the same transaction that marks the event done, so what it writes
 * happens exactly once. It must not call an outside service: queue that instead.
 */
export type EventHandler = (tx: TenantTx, event: OutboxEvent) => Promise<void>;

/** Keyed by event type. An event nothing listens for is simply marked done. */
export type EventHandlers = Partial<Record<string, EventHandler[]>>;

export async function workOutbox(
  database: Database,
  handlers: EventHandlers,
  logger: Logger,
): Promise<void> {
  await database.jobs.workOutbox(async ({ clinicId, eventId }) => {
    try {
      await database.withTenant(clinicId, async (tx) => {
        const event = await lockPendingEvent(tx, eventId);
        if (!event) return;
        for (const handle of handlers[event.type] ?? []) await handle(tx, event);
        await markEventProcessed(tx, eventId);
      });
    } catch (error) {
      logger.warn('background job failed', { job: 'outbox', ...describeError(error) });
      // The queue stores what is thrown, and database errors quote patient data.
      // eslint-disable-next-line preserve-caught-error -- a cause would be stored too
      throw new Error('Outbox event failed');
    }
  });
}
