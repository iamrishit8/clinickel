/** Reads and writes of the pipeline's own tables. All run inside a tenant transaction. */
import { and, eq, gte, isNull, sql } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { auditLog, idempotencyKeys, outboxEvents } from './schema/index.ts';

export type NewAuditEntry = Omit<
  typeof auditLog.$inferInsert,
  'id' | 'origin' | 'local' | 'position' | 'seq' | 'prevHash' | 'hash' | 'occurredAt'
>;

export async function appendAudit(tx: TenantTx, entries: NewAuditEntry[]): Promise<void> {
  // One at a time: each entry chains to the one before it.
  for (const entry of entries) await tx.insert(auditLog).values(entry);
}

/**
 * Numbers of the clinic's audit entries that were altered, or whose neighbour was altered or
 * removed, in any server's chain. Empty when every chain is whole. Removal of a chain's newest
 * entries cannot be seen from the chain alone.
 */
export async function findBrokenAuditEntries(tx: TenantTx): Promise<number[]> {
  const result = (await tx.execute(sql`
    select distinct seq::int as seq from (
      select seq,
             hash <> app.audit_hash(a) as altered,
             seq <> coalesce(lag(seq) over w, 0) + 1 as gap,
             prev_hash <> coalesce(lag(hash) over w, '') as unlinked
      from audit_log a
      window w as (partition by origin order by seq, position)
    ) checked
    where altered or gap or unlinked
    order by seq
  `)) as unknown as { rows: { seq: number }[] };
  return result.rows.map((row) => row.seq);
}

export type OutboxEvent = typeof outboxEvents.$inferSelect;

export async function insertOutboxEvent(
  tx: TenantTx,
  event: { clinicId: string; type: string; payload: unknown },
): Promise<string> {
  const [row] = await tx.insert(outboxEvents).values(event).returning({ id: outboxEvents.id });
  if (!row) throw new Error('Outbox event was not saved');
  return row.id;
}

/** The event, locked until the transaction ends, or nothing if it is already done. */
export async function lockPendingEvent(
  tx: TenantTx,
  eventId: string,
): Promise<OutboxEvent | undefined> {
  const [event] = await tx
    .select()
    .from(outboxEvents)
    .where(and(eq(outboxEvents.id, eventId), isNull(outboxEvents.processedAt)))
    .for('update');
  return event;
}

export async function markEventProcessed(tx: TenantTx, eventId: string): Promise<void> {
  await tx
    .update(outboxEvents)
    .set({ processedAt: new Date() })
    .where(eq(outboxEvents.id, eventId));
}

export type IdempotencyClaim = Pick<
  typeof idempotencyKeys.$inferInsert,
  'clinicId' | 'key' | 'action' | 'actorId' | 'requestHash'
>;

/**
 * Takes the key for this transaction and returns nothing, or returns what was
 * saved by the request that already used it. A concurrent request with the same
 * key waits here until the first one commits or rolls back.
 */
export async function claimIdempotencyKey(tx: TenantTx, claim: IdempotencyClaim) {
  const claimed = await tx
    .insert(idempotencyKeys)
    .values(claim)
    .onConflictDoNothing()
    .returning({ key: idempotencyKeys.key });
  if (claimed.length > 0) return undefined;
  const [earlier] = await tx
    .select()
    .from(idempotencyKeys)
    .where(eq(idempotencyKeys.key, claim.key));
  if (!earlier) throw new Error('Idempotency key is taken but cannot be read');
  // Null only for a claim that never saved a result, which cannot have committed.
  const saved = earlier.result as { value: unknown } | null;
  return { ...earlier, result: saved?.value };
}

export async function saveIdempotentResult(tx: TenantTx, key: string, result: unknown) {
  // Wrapped, because Drizzle parses a bare JSON string a second time: "14" would return as 14.
  await tx
    .update(idempotencyKeys)
    .set({ result: { value: result } })
    .where(eq(idempotencyKeys.key, key));
}

/** Which of these records this person has already been logged as seeing, since a given time. */
export async function viewedSince(
  tx: TenantTx,
  { actorId, action, since }: { actorId: string; action: string; since: Date },
): Promise<Set<string>> {
  const rows = await tx
    .select({ entityId: auditLog.entityId })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.actorId, actorId),
        eq(auditLog.action, action),
        gte(auditLog.occurredAt, since),
      ),
    );
  return new Set(rows.flatMap(({ entityId }) => entityId ?? []));
}
