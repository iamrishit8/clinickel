/**
 * Carrying the audit log between servers. An entry goes as it was written, keeping its origin's
 * number, time and hashes, and is only ever added. All run inside a tenant transaction.
 */
import { sql } from 'drizzle-orm';
import type { TenantTx } from './database.ts';

export interface AuditPageOut {
  /** Each entry as JSON text. */
  entries: string[];
  /** Ask from here next time. */
  next: number;
  more: boolean;
}

/**
 * Entries that reached this database after position `after`, in that order: at most `limit`, and
 * fewer if they are large. With `localOnly`, those written here.
 */
export async function auditEntriesAfter(
  tx: TenantTx,
  {
    after,
    localOnly = false,
    excludeOrigin,
    limit = 100,
    maxBytes = 1_000_000,
  }: {
    after: number;
    localOnly?: boolean;
    /** Leaves out what that server wrote itself. */
    excludeOrigin?: string | undefined;
    limit?: number;
    maxBytes?: number;
  },
): Promise<AuditPageOut> {
  const { rows } = (await tx.execute(sql`
    select position::int as position, (to_jsonb(a) - 'position' - 'local')::text as entry
    from audit_log a
    where position > ${after} ${localOnly ? sql`and local` : sql``}
      ${excludeOrigin ? sql`and origin <> ${excludeOrigin}::uuid` : sql``}
    order by position limit ${limit + 1}
  `)) as unknown as { rows: { position: number; entry: string }[] };
  const page: AuditPageOut = { entries: [], next: after, more: false };
  let bytes = 0;
  for (const { position, entry } of rows) {
    bytes += entry.length;
    if (page.entries.length === limit || (bytes > maxBytes && page.entries.length > 0)) {
      return { ...page, more: true };
    }
    page.entries.push(entry);
    page.next = position;
  }
  return page;
}

export interface ReceivedAudit {
  /** Entries that were not already here. */
  written: number;
  /** Entries claiming to have been written by this server, when those are not allowed. */
  refused: number;
}

/**
 * Adds another server's entries. One already here is left alone, so this is safe to repeat.
 * `refuseOwn` is for a sender that has no business holding entries written here.
 */
export async function receiveAuditEntries(
  tx: TenantTx,
  entries: readonly string[],
  { refuseOwn = false }: { refuseOwn?: boolean } = {},
): Promise<ReceivedAudit> {
  const result: ReceivedAudit = { written: 0, refused: 0 };
  // Tells the chaining trigger to keep what the origin wrote.
  await tx.execute(sql`select set_config('app.audit_receiving', 'on', true)`);
  for (const entry of entries) {
    const { rows } = (await tx.execute(sql`
      select origin = app.server_id() as own
      from jsonb_populate_record(null::audit_log, ${entry}::jsonb)
    `)) as unknown as { rows: { own: boolean }[] };
    if (refuseOwn && rows[0]?.own) {
      result.refused += 1;
      continue;
    }
    const added = (await tx.execute(sql`
      insert into audit_log
      select * from jsonb_populate_record(null::audit_log, ${entry}::jsonb || '{"position": 0, "local": false}')
      on conflict (id) do nothing
      returning id
    `)) as unknown as { rows: unknown[] };
    result.written += added.rows.length;
  }
  // Anything written here later in this transaction is chained as usual.
  await tx.execute(sql`select set_config('app.audit_receiving', '', true)`);
  return result;
}
