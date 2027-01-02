/**
 * Background jobs on pg-boss, which keeps them in the same database. Job data is
 * visible across clinics, so it holds IDs only, never anything about a person.
 */
import { sql } from 'drizzle-orm';
import { fromDrizzle, PgBoss, type ConstructorOptions, type DrizzleTransactionLike } from 'pg-boss';
import type { TenantTx } from './database.ts';

const OUTBOX = 'outbox';
/** Jobs that failed every retry wait here to be looked at. */
const OUTBOX_DEAD = 'outbox-dead';
/** Messages to hand to an outside service, tried again soon while it is out of reach. */
const SEND = 'send';
const SEND_RETRY_SECONDS = 30;

/** Photos waiting to be read by an outside service: slow, and out of reach without internet. */
const READ = 'read';

// A hub may be switched off for weeks; waiting work must still be there afterwards.
const KEEP_SECONDS = 365 * 24 * 60 * 60;

export interface OutboxJob {
  clinicId: string;
  eventId: string;
}

export interface SendJob {
  clinicId: string;
  messageId: string;
}

export interface ReadJob {
  clinicId: string;
  requestId: string;
}

export interface Jobs {
  /** Queued only if the transaction commits. */
  enqueueRead(tx: TenantTx, job: ReadJob): Promise<void>;
  /** A rejected handler is retried, less often each time, up to every ten minutes. */
  workReads(handler: (job: ReadJob) => Promise<void>): Promise<void>;
  /** Queued only if the transaction commits. */
  enqueueSend(tx: TenantTx, job: SendJob): Promise<void>;
  /** A rejected handler is retried every half minute; the handler decides when to give up. */
  workSends(handler: (job: SendJob) => Promise<void>): Promise<void>;
  /** Queued only if the transaction commits. */
  enqueueOutbox(tx: TenantTx, job: OutboxJob): Promise<void>;
  /** A rejected handler is retried later. */
  workOutbox(handler: (job: OutboxJob) => Promise<void>): Promise<void>;
  stop(): Promise<void>;
}

export type JobConnection = Pick<ConstructorOptions, 'connectionString' | 'db' | 'backend' | 'max'>;

/** Creates or upgrades the job tables and queues. Needs the owning database user. */
export async function installJobs(
  connection: JobConnection,
  asOwner: (statement: string) => Promise<unknown>,
): Promise<void> {
  const boss = new PgBoss({ ...connection, supervise: false, schedule: false });
  // Failures also reject the calls below; without a listener the event would crash the process.
  boss.on('error', () => {});
  await boss.start();
  try {
    await boss.createQueue(OUTBOX_DEAD, { retentionSeconds: KEEP_SECONDS });
    await boss.createQueue(OUTBOX, {
      deadLetter: OUTBOX_DEAD,
      retryLimit: 12,
      retryDelay: 5,
      retryBackoff: true,
      retryDelayMax: 3600,
      retentionSeconds: KEEP_SECONDS,
    });
    await boss.createQueue(SEND, {
      // Enough to outlast the day; a message stops being worth sending long before.
      retryLimit: 5000,
      retryDelay: SEND_RETRY_SECONDS,
      retentionSeconds: KEEP_SECONDS,
    });
    await boss.createQueue(READ, {
      // The handler gives up after some days; these outlast that.
      retryLimit: 2000,
      retryDelay: SEND_RETRY_SECONDS,
      retryBackoff: true,
      retryDelayMax: 600,
      retentionSeconds: KEEP_SECONDS,
    });
  } finally {
    await boss.stop();
  }
  await asOwner('grant usage on schema pgboss to clinickel_app');
  await asOwner(
    'grant select, insert, update, delete on all tables in schema pgboss to clinickel_app',
  );
  await asOwner('grant usage on all sequences in schema pgboss to clinickel_app');
}

export interface JobOptions {
  onError: (error: Error) => void;
  /** Off in tests, where maintenance timers only get in the way. */
  maintain?: boolean;
}

/** Joins an installed job queue with the application's restricted user. */
export async function startJobs(
  connection: JobConnection,
  { onError, maintain = true }: JobOptions,
): Promise<Jobs> {
  const boss = new PgBoss({
    ...connection,
    migrate: false,
    createSchema: false,
    supervise: maintain,
    schedule: maintain,
    // Rebuilding indexes needs the owner of the tables.
    reindex: false,
  });
  boss.on('error', onError);
  await boss.start();
  const enqueue = async (queue: string, tx: TenantTx, data: object) => {
    const id = await boss.send(queue, data, {
      db: fromDrizzle(tx as unknown as DrizzleTransactionLike, sql),
    });
    if (!id) throw new Error('Job was not queued');
  };
  return {
    enqueueOutbox: (tx, { clinicId, eventId }) => enqueue(OUTBOX, tx, { clinicId, eventId }),
    enqueueSend: (tx, { clinicId, messageId }) => enqueue(SEND, tx, { clinicId, messageId }),
    enqueueRead: (tx, { clinicId, requestId }) => enqueue(READ, tx, { clinicId, requestId }),
    async workReads(handler) {
      await boss.work<ReadJob>(READ, { pollingIntervalSeconds: 0.5 }, async (jobs) => {
        for (const job of jobs) await handler(job.data);
      });
    },
    async workSends(handler) {
      await boss.work<SendJob>(SEND, { pollingIntervalSeconds: 0.5 }, async (jobs) => {
        for (const job of jobs) await handler(job.data);
      });
    },
    async workOutbox(handler) {
      await boss.work<OutboxJob>(OUTBOX, { pollingIntervalSeconds: 0.5 }, async (jobs) => {
        for (const job of jobs) await handler(job.data);
      });
    },
    // Within the server's shutdown limit; an unfinished job is retried.
    stop: () => boss.stop({ timeout: 5000 }),
  };
}
