/** Reading the audit log. All run inside a tenant transaction. */
import { and, count, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { auditLog, patients } from './schema/index.ts';

export type AuditRow = typeof auditLog.$inferSelect;

export interface AuditSearch {
  actorId?: string | undefined;
  entityType?: string | undefined;
  entityId?: string | undefined;
  /** Only actions ending in one of `verbs`, or only the others. */
  verbs?: { list: readonly string[]; matching: boolean } | undefined;
  /** Days as `YYYY-MM-DD` in India, both included. */
  from?: string | undefined;
  to?: string | undefined;
  /** The ID of an entry: only those before it in this order. */
  before?: string | undefined;
}

/** The moment a day begins in India, `later` days on. */
const dayStart = (day: string, later = 0) =>
  sql`((${day}::date + ${later}::int)::timestamp at time zone 'Asia/Kolkata')`;

/**
 * Newest first, by when it happened on the server that wrote it, since entries received by sync
 * arrive later than they were made.
 */
export function searchAudit(tx: TenantTx, search: AuditSearch, limit: number): Promise<AuditRow[]> {
  const { actorId, entityType, entityId, verbs, from, to, before } = search;
  const wanted: (SQL | undefined)[] = [
    actorId ? eq(auditLog.actorId, actorId) : undefined,
    entityType ? eq(auditLog.entityType, entityType) : undefined,
    entityId ? eq(auditLog.entityId, entityId) : undefined,
    // Compared in the database, which keeps microseconds.
    before
      ? sql`(${auditLog.occurredAt}, ${auditLog.position}) <
            (select occurred_at, position from audit_log where id = ${before}::uuid)`
      : undefined,
    from ? sql`${auditLog.occurredAt} >= ${dayStart(from)}` : undefined,
    to ? sql`${auditLog.occurredAt} < ${dayStart(to, 1)}` : undefined,
  ];
  if (verbs) {
    const ending = `\\.(${verbs.list.join('|')})$`;
    wanted.push(
      verbs.matching ? sql`${auditLog.action} ~ ${ending}` : sql`${auditLog.action} !~ ${ending}`,
    );
  }
  return tx
    .select()
    .from(auditLog)
    .where(and(...wanted))
    .orderBy(desc(auditLog.occurredAt), desc(auditLog.position))
    .limit(limit);
}

export async function countAuditEntries(tx: TenantTx): Promise<number> {
  const [row] = await tx.select({ entries: count() }).from(auditLog);
  return row?.entries ?? 0;
}

export async function patientNames(tx: TenantTx, ids: string[]) {
  if (ids.length === 0) return [];
  return tx
    .select({ id: patients.id, name: patients.fullName })
    .from(patients)
    .where(inArray(patients.id, ids));
}
