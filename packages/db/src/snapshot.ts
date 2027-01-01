/**
 * A copy of everything the database holds, for backup and restore. The Postgres that ships with
 * Clinickel has no pg_dump, so rows are read here, each as Postgres writes it in text, which it
 * reads back exactly. Needs the owning (admin) user: it sees every clinic.
 */
import pg from 'pg';
import { connectDatabase } from './database.ts';
import { SCHEMA_VERSION } from './migrate.ts';

export type SnapshotRecord =
  | { type: 'schema'; version: number }
  | { type: 'rows'; table: string; rows: string[] }
  | { type: 'sequence'; name: string; value: string };

const PAGE = 200;

export class SnapshotError extends Error {
  override readonly name = 'SnapshotError';
}

async function connected<T>(url: string, work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  // Lost between two queries, as a power cut to the database would: the next one fails.
  client.on('error', () => {});
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/** The job queue's tables are not copied: its jobs are queued again from the outbox. */
async function tables(client: pg.Client): Promise<string[]> {
  const { rows } = await client.query<{ name: string }>(
    `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' order by 1`,
  );
  return rows.map((row) => row.name);
}

/** One moment in time: the server carries on writing while this reads. */
export async function readSnapshot(
  adminUrl: string,
  write: (record: SnapshotRecord) => Promise<void>,
): Promise<void> {
  await connected(adminUrl, async (client) => {
    await client.query('begin isolation level repeatable read read only');
    const applied = await client.query<{ count: number }>(
      'select count(*)::int as count from drizzle.__drizzle_migrations',
    );
    await write({ type: 'schema', version: applied.rows[0]?.count ?? 0 });
    for (const table of await tables(client)) {
      const name = client.escapeIdentifier(table);
      await client.query(
        `declare snapshot no scroll cursor for select t::text as row from public.${name} t`,
      );
      for (;;) {
        const { rows } = await client.query<{ row: string }>(`fetch ${PAGE} from snapshot`);
        if (rows.length === 0) break;
        await write({ type: 'rows', table, rows: rows.map((r) => r.row) });
      }
      await client.query('close snapshot');
    }
    const sequences = await client.query<{ name: string; value: string }>(
      `select sequencename as name, last_value::text as value from pg_sequences
       where schemaname = 'public' and last_value is not null`,
    );
    for (const { name, value } of sequences.rows) await write({ type: 'sequence', name, value });
    await client.query('commit');
  });
}

/**
 * Replaces the rows of a database migrated to the snapshot's schema version. All or nothing: if
 * `records` fails part way, as a damaged backup file does, nothing changes.
 *
 * Triggers stay off, so that rows arrive as they were: nothing is stamped, logged for sync or
 * chained again. Sessions are left out, so that a device signed out since the backup does not
 * come back signed in.
 */
export async function loadSnapshot(
  adminUrl: string,
  records: AsyncIterable<SnapshotRecord>,
): Promise<void> {
  await connected(adminUrl, async (client) => {
    await client.query('begin');
    await client.query('set local session_replication_role = replica');
    const known = await tables(client);
    await client.query(
      `truncate ${known.map((t) => `public.${client.escapeIdentifier(t)}`).join(', ')}`,
    );
    for await (const record of records) {
      if (record.type === 'rows') {
        if (!known.includes(record.table)) throw new SnapshotError('Unknown table in backup');
        if (record.table === 'sessions') continue;
        const name = `public.${client.escapeIdentifier(record.table)}`;
        await client.query(
          `insert into ${name} select (r.value::${name}).* from unnest($1::text[]) as r(value)`,
          [record.rows],
        );
      } else if (record.type === 'sequence') {
        await client.query('select setval($1::regclass, $2::bigint)', [
          `public.${client.escapeIdentifier(record.name)}`,
          record.value,
        ]);
      }
    }
    await client.query('commit');
  });
}

/** After a restore: events saved but not yet acted on get their jobs back. */
export async function requeuePendingEvents(adminUrl: string, appUrl: string): Promise<number> {
  const pending = await connected(adminUrl, async (client) => {
    const { rows } = await client.query<{ clinicId: string; eventId: string }>(
      `select clinic_id as "clinicId", id as "eventId" from outbox_events
       where processed_at is null order by id`,
    );
    return rows;
  });
  const database = await connectDatabase(appUrl, { onError: () => {} });
  try {
    for (const job of pending) {
      await database.withTenant(job.clinicId, (tx) => database.jobs.enqueueOutbox(tx, job));
    }
  } finally {
    await database.close();
  }
  return pending.length;
}

/** A backup from a newer version holds columns this one does not know. */
export function canRestore(version: number): boolean {
  return version >= 1 && version <= SCHEMA_VERSION;
}
