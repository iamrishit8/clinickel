/**
 * The change log and applying another server's changes. All run inside a tenant transaction, so
 * row-level security keeps whatever arrives within the one clinic.
 */
import {
  checkOwnerRemains,
  IDENTITY_PERMISSIONS,
  mergeFields,
  sameValue,
  type StaffRole,
} from '@clinickel/core';
import {
  and,
  asc,
  eq,
  getTableColumns,
  getTableName,
  isNull,
  sql,
  type SQL,
  type Table,
} from 'drizzle-orm';
import { endSessions, forgetMemberEverywhere } from './access.ts';
import type { TenantTx } from './database.ts';
import { appendAudit, type NewAuditEntry } from './records.ts';
import { settle, type Relog } from './sync-rules.ts';
import { userIdForPhone } from './identity.ts';
import {
  branches,
  clinicalEntries,
  clinics,
  consentEvents,
  doctorProfiles,
  appointments,
  doctorSchedules,
  holidays,
  letterheads,
  membershipBranches,
  medicines,
  certificateCancellations,
  certificates,
  bills,
  payments,
  advanceUses,
  creditNotes,
  refunds,
  cashOpenings,
  cashCounts,
  vendors,
  expenses,
  expensePayments,
  expenseStrikes,
  insurancePolicies,
  claims,
  claimEvents,
  claimReleases,
  discountLimits,
  discountRequests,
  discountDecisions,
  paymentChecks,
  upiAccounts,
  services,
  taxRegistrations,
  prescriptions,
  signedPrescriptions,
  prescriptionTemplates,
  memberships,
  openingPeriods,
  paperPages,
  paperReadingRequests,
  paperReadings,
  paperReviews,
  patients,
  queueEntries,
  syncHeld,
  syncHubs,
  syncState,
  inkEntries,
  visitNotes,
  vitalReadings,
} from './schema/index.ts';

interface SyncedTable {
  table: Table;
  /** Names a record on every server. The triggers in the migrations use the same columns. */
  key: readonly string[];
  /** A ledger: rows are only ever added. */
  appendOnly?: boolean;
  /** Elsewhere records are closed, never removed, so a received removal is refused. */
  deletable?: boolean;
  /**
   * Merged field by field, by the times in `field_times`, instead of the later record winning.
   * Lists the columns that must be taken from one side together.
   */
  together?: readonly (readonly string[])[];
}

/** In an order in which each table refers only to those before it, or to itself. */
const TABLES: readonly SyncedTable[] = [
  { table: clinics, key: ['id'] },
  { table: branches, key: ['id'] },
  { table: memberships, key: ['id'] },
  {
    table: membershipBranches,
    key: ['clinic_id', 'membership_id', 'branch_id'],
    deletable: true,
  },
  {
    table: patients,
    key: ['id'],
    together: [
      ['date_of_birth', 'date_of_birth_estimated'],
      ['merged_into_id', 'merged_at'],
    ],
  },
  { table: consentEvents, key: ['id'], appendOnly: true },
  { table: openingPeriods, key: ['clinic_id', 'branch_id', 'day', 'opens'], deletable: true },
  { table: doctorProfiles, key: ['clinic_id', 'membership_id'] },
  { table: letterheads, key: ['clinic_id'] },
  { table: doctorSchedules, key: ['clinic_id', 'membership_id', 'branch_id'] },
  { table: holidays, key: ['id'] },
  { table: appointments, key: ['id'] },
  { table: queueEntries, key: ['id'] },
  { table: medicines, key: ['id'] },
  { table: clinicalEntries, key: ['id'], appendOnly: true },
  { table: vitalReadings, key: ['id'], appendOnly: true },
  { table: inkEntries, key: ['id'], appendOnly: true },
  { table: paperPages, key: ['id'], appendOnly: true },
  { table: paperReadingRequests, key: ['id'], appendOnly: true },
  { table: paperReadings, key: ['id'], appendOnly: true },
  { table: paperReviews, key: ['id'], appendOnly: true },
  { table: visitNotes, key: ['clinic_id', 'patient_id', 'membership_id', 'date', 'section'] },
  { table: prescriptions, key: ['clinic_id', 'patient_id', 'membership_id', 'date'] },
  { table: prescriptionTemplates, key: ['id'] },
  { table: signedPrescriptions, key: ['id'], appendOnly: true },
  { table: certificates, key: ['id'], appendOnly: true },
  { table: certificateCancellations, key: ['id'], appendOnly: true },
  { table: services, key: ['id'] },
  { table: taxRegistrations, key: ['clinic_id', 'branch_id'] },
  { table: discountLimits, key: ['clinic_id', 'role'] },
  { table: bills, key: ['id'], appendOnly: true },
  { table: upiAccounts, key: ['clinic_id', 'branch_id'] },
  { table: payments, key: ['id'], appendOnly: true },
  { table: advanceUses, key: ['id'], appendOnly: true },
  { table: paymentChecks, key: ['id'], appendOnly: true },
  { table: creditNotes, key: ['id'], appendOnly: true },
  { table: refunds, key: ['id'], appendOnly: true },
  { table: cashOpenings, key: ['id'], appendOnly: true },
  { table: cashCounts, key: ['id'], appendOnly: true },
  { table: vendors, key: ['id'] },
  { table: expenses, key: ['id'], appendOnly: true },
  { table: expensePayments, key: ['id'], appendOnly: true },
  { table: expenseStrikes, key: ['id'], appendOnly: true },
  { table: insurancePolicies, key: ['id'] },
  { table: claims, key: ['id'], appendOnly: true },
  { table: claimEvents, key: ['id'], appendOnly: true },
  { table: claimReleases, key: ['id'], appendOnly: true },
  { table: discountRequests, key: ['id'], appendOnly: true },
  { table: discountDecisions, key: ['id'], appendOnly: true },
];

export const SYNCED_TABLE_NAMES = TABLES.map(({ table }) => getTableName(table));

export interface SyncChange {
  table: string;
  key: Record<string, string | number>;
  deleted: boolean;
  /** When the change was made, to the microsecond. */
  changedAt: string;
  /** The whole record; null once deleted. A membership carries a phone number, not a user ID. */
  data: Record<string, unknown> | null;
}

export interface ChangePage {
  changes: SyncChange[];
  /** Ask from here next time. */
  next: number;
  more: boolean;
}

const rows = async <Row>(tx: TenantTx, query: SQL) =>
  ((await tx.execute(query)) as unknown as { rows: Row[] }).rows;

const specFor = (name: string) => {
  const spec = TABLES.find(({ table }) => getTableName(table) === name);
  if (!spec) throw new Error('Not a synced table');
  return spec;
};

const names = (columns: readonly string[], prefix = '') =>
  sql.raw(columns.map((column) => `${prefix}"${column}"`).join(', '));

/** A record of the table's own type, built from JSON. */
const record = (table: Table, value: unknown) =>
  sql`jsonb_populate_record(null::${table}, ${JSON.stringify(value)}::jsonb)`;

const matches = ({ key }: SyncedTable) =>
  sql.raw(key.map((column) => `t."${column}" = k."${column}"`).join(' and '));

async function readRecord(tx: TenantTx, spec: SyncedTable, key: SyncChange['key']) {
  const [data, join] =
    spec.table === memberships
      ? [
          sql`(to_jsonb(t) - 'user_id') || jsonb_build_object('phone', u.phone)`,
          sql`join users u on u.id = t.user_id`,
        ]
      : [sql`to_jsonb(t)`, sql``];
  const [found] = await rows<{ data: Record<string, unknown> }>(
    tx,
    sql`select ${data} as data from ${spec.table} t ${join}
        cross join ${record(spec.table, key)} k where ${matches(spec)}`,
  );
  return found?.data;
}

/**
 * Changes after `after`, oldest first: at most `limit`, and fewer if they are large (a logo).
 * With `localOnly`, those made here.
 */
export async function changesAfter(
  tx: TenantTx,
  {
    after,
    localOnly = false,
    limit = 100,
    maxBytes = 1_000_000,
  }: { after: number; localOnly?: boolean; limit?: number; maxBytes?: number },
): Promise<ChangePage> {
  const entries = await rows<{
    table_name: string;
    row_key: SyncChange['key'];
    seq: number;
    deleted: boolean;
    changed_at: string;
  }>(
    tx,
    sql`select table_name, row_key, seq::int as seq, deleted, to_jsonb(changed_at) #>> '{}' as changed_at
        from sync_changes where seq > ${after} ${localOnly ? sql`and local` : sql``}
        order by seq limit ${limit + 1}`,
  );
  const page: ChangePage = { changes: [], next: after, more: false };
  // Everything refers to the clinic, so a server starting from nothing gets it first, even if it
  // was renamed last.
  if (after === 0 && !localOnly) {
    const [clinic] = await rows<{ id: string; changed_at: string }>(
      tx,
      sql`select c.id, to_jsonb(s.changed_at) #>> '{}' as changed_at from clinics c
          join sync_changes s on s.table_name = 'clinics' and s.clinic_id = c.id`,
    );
    if (clinic) {
      const spec = specFor('clinics');
      const key = { id: clinic.id };
      const data = (await readRecord(tx, spec, key)) ?? null;
      page.changes.push({
        table: 'clinics',
        key,
        deleted: false,
        changedAt: clinic.changed_at,
        data,
      });
    }
  }
  let bytes = 0;
  for (const [index, entry] of entries.entries()) {
    if (index === limit) return { ...page, more: true };
    const spec = specFor(entry.table_name);
    const data = entry.deleted ? null : await readRecord(tx, spec, entry.row_key);
    // Gone since the log was read: its removal has a later entry.
    if (data !== undefined) {
      bytes += JSON.stringify(data).length;
      if (bytes > maxBytes && page.changes.length > 0) return { ...page, more: true };
      page.changes.push({
        table: entry.table_name,
        key: entry.row_key,
        deleted: entry.deleted,
        changedAt: entry.changed_at,
        data,
      });
    }
    page.next = entry.seq;
  }
  return page;
}

async function upsert(
  tx: TenantTx,
  { table, key, appendOnly }: SyncedTable,
  data: Record<string, unknown>,
) {
  const columns = Object.values(getTableColumns(table)).map((column) => column.name);
  const changed = columns.filter((column) => !key.includes(column));
  const onConflict =
    appendOnly || changed.length === 0
      ? sql`do nothing`
      : sql`(${names(key)}) do update set (${names(changed)}) = row(${names(changed, 'excluded.')})`;
  await tx.execute(
    sql`insert into ${table} (${names(columns)})
        select ${names(columns)} from ${record(table, data)}
        on conflict ${onConflict}`,
  );
}

/** A membership is matched to this server's user for the number, and losing it ends sessions. */
async function upsertMembership(tx: TenantTx, spec: SyncedTable, data: Record<string, unknown>) {
  const { phone, ...rest } = data;
  if (typeof phone !== 'string') throw new Error('A membership arrived without its number');
  const userId = await userIdForPhone(tx, phone);
  const id = String(rest['id']);
  const [before] = await tx.select().from(memberships).where(eq(memberships.id, id));
  await upsert(tx, spec, { ...rest, user_id: userId });
  if (before && (rest['active'] !== true || before.userId !== userId)) {
    await endSessions(tx, { membershipId: id }, new Date());
    await forgetMemberEverywhere(tx, id);
  }
}

/** Would leave the clinic with no owner: two sides each removed a different one. */
class LastOwner extends Error {
  readonly audit: NewAuditEntry;
  constructor(audit: NewAuditEntry) {
    super('The clinic would have no owner');
    this.audit = audit;
  }
}

async function keepAnOwner(tx: TenantTx, data: Record<string, unknown>) {
  const all = await tx.select().from(memberships);
  const before = all.find((one) => one.id === data['id']);
  if (!before) return;
  const after = {
    roles: data['roles'] as StaffRole[],
    registrationNumber: null,
    active: data['active'] === true,
  };
  const others = all.filter(
    (one) => one.id !== before.id && one.active && one.roles.includes('owner'),
  );
  try {
    checkOwnerRemains(before, after, others.length);
  } catch {
    throw new LastOwner({
      clinicId: before.clinicId,
      actorKind: 'system',
      action: IDENTITY_PERMISSIONS.updateStaff.action,
      entityType: 'staff',
      entityId: before.id,
      before: { roles: after.roles, active: after.active },
      after: { roles: before.roles, active: before.active },
    });
  }
}

/** The record as this server writes it, so that two of them can be compared. */
async function asStored(tx: TenantTx, { table }: SyncedTable, data: Record<string, unknown>) {
  const [found] = await rows<{ data: Record<string, unknown> }>(
    tx,
    sql`select to_jsonb(r) as data from ${record(table, data)} r`,
  );
  return found?.data ?? data;
}

/**
 * Writes one change unless what is here is as new. Returns the key it is logged under, and
 * whether what is now here has something the sender lacks and must be sent back.
 */
async function applyOne(tx: TenantTx, change: SyncChange) {
  const spec = specFor(change.table);
  const { data } = change;
  if (change.deleted !== (data === null)) throw new Error('A change contradicts itself');
  const key = data
    ? (Object.fromEntries(spec.key.map((column) => [column, data[column]])) as SyncChange['key'])
    : change.key;
  const result = (written: boolean, local = false) => ({ key, written, local });
  // Locked first, so that a change being made here now is finished and logged before we compare.
  if (!spec.appendOnly) {
    await tx.execute(
      sql`select 1 from ${spec.table} t cross join ${record(spec.table, key)} k
          where ${matches(spec)} for update of t`,
    );
  }
  const [here] = await rows<{ as_new: boolean; changed_at: string }>(
    tx,
    sql`select changed_at >= ${change.changedAt}::timestamptz as as_new,
          to_jsonb(changed_at) #>> '{}' as changed_at
        from sync_changes
        where table_name = ${change.table} and row_key = ${JSON.stringify(key)}::jsonb`,
  );
  // Even a record changed earlier as a whole may hold a later change to one of its fields.
  if (spec.together && data) {
    const mine = await readRecord(tx, spec, key);
    if (mine) {
      const theirs = await asStored(tx, spec, data);
      const merged = mergeFields(
        { data: mine, changedAt: here?.changed_at ?? change.changedAt },
        { data: theirs, changedAt: change.changedAt },
        spec.together,
      );
      if (sameValue(merged, mine)) return result(false);
      await upsert(tx, spec, merged);
      return result(true, !sameValue(merged, theirs));
    }
  }
  if (here?.as_new) return result(false);

  if (data === null) {
    if (!spec.deletable) throw new Error('These records are never removed');
    await tx.execute(
      sql`delete from ${spec.table} t using ${record(spec.table, key)} k where ${matches(spec)}`,
    );
  } else if (spec.table === memberships) {
    await keepAnOwner(tx, data);
    await upsertMembership(tx, spec, data);
  } else {
    await upsert(tx, spec, data);
  }
  return result(true);
}

/** The Postgres code, if this is a broken constraint: something a later change may put right. */
function constraintCode(error: unknown): string | undefined {
  for (let at = error; at instanceof Error; at = at.cause) {
    const code = 'code' in at ? at.code : undefined;
    if (typeof code === 'string') return code.startsWith('23') ? code : undefined;
  }
  return undefined;
}

const identity = (change: SyncChange) =>
  `${change.table}:${JSON.stringify(Object.entries(change.key).sort())}`;

const rank = (change: SyncChange) => {
  const at = SYNCED_TABLE_NAMES.indexOf(change.table);
  // Removals first, children before parents, to free the names that new records take.
  return change.deleted ? -1 - at : at;
};

export interface Applied {
  written: number;
  /** All now waiting for something that has not arrived, or for a decision. */
  held: number;
}

/**
 * Applies another server's changes by the conflict rules. Safe to repeat: a change already here is
 * left alone. One that breaks a constraint is set aside, not allowed to stop the rest. With
 * `retryHeld`, those set aside before are tried again and what the two sides broke between them is
 * put right: ask for it on the last page, when what they wait for may have arrived.
 */
export async function applyChanges(
  tx: TenantTx,
  clinicId: string,
  incoming: readonly SyncChange[],
  { retryHeld = true }: { retryHeld?: boolean } = {},
): Promise<Applied> {
  // Stops the triggers logging these as made here.
  await tx.execute(sql`select set_config('app.sync_applying', 'on', true)`);
  const earlier = (await tx.select().from(syncHeld).orderBy(asc(syncHeld.heldAt))).map(
    (row) => row.change as SyncChange,
  );
  const held = new Set(earlier.map(identity));
  const waiting = new Map(
    retryHeld ? earlier.map((change) => [identity(change), change] as const) : [],
  );
  const heldAsOf = new Map(earlier.map((one) => [identity(one), Date.parse(one.changedAt)]));
  for (const change of incoming) {
    // A page delivered late must not replace a newer change that is waiting.
    if (Date.parse(change.changedAt) < (heldAsOf.get(identity(change)) ?? 0)) continue;
    waiting.set(identity(change), change);
  }

  let pending = [...waiting.values()].sort((a, b) => rank(a) - rank(b));
  const done: { change: SyncChange; key: SyncChange['key']; written: boolean; local: boolean }[] =
    [];
  const failed = new Map<SyncChange, string>();
  const ownerless = new Map<SyncChange, NewAuditEntry>();
  // Again for as long as something succeeds: a record may refer to one that comes later.
  for (let progress = true; progress && pending.length > 0;) {
    progress = false;
    const left: SyncChange[] = [];
    for (const change of pending) {
      try {
        // A savepoint, so that a refusal leaves the rest of the transaction usable.
        const result = await tx.transaction((inner) => applyOne(inner, change));
        done.push({ change, ...result });
        progress = true;
      } catch (error) {
        const code = error instanceof LastOwner ? 'owner' : constraintCode(error);
        if (error instanceof LastOwner) ownerless.set(change, error.audit);
        if (!code) throw error;
        failed.set(change, code);
        left.push(change);
      }
    }
    pending = left;
  }

  const notes: NewAuditEntry[] = [];
  const relogs: Relog[] = [];
  for (const change of pending) {
    const note = ownerless.get(change);
    // Nothing that arrived gave the clinic another owner: the one here stays, and says so.
    if (retryHeld && note) {
      notes.push(note);
      relogs.push({
        table: change.table,
        key: change.key,
        deleted: false,
        after: change.changedAt,
      });
      continue;
    }
    const row = {
      clinicId,
      tableName: change.table,
      rowKey: change.key,
      change,
      errorCode: failed.get(change) ?? '',
    };
    await tx
      .insert(syncHeld)
      .values(row)
      .onConflictDoUpdate({
        target: [syncHeld.clinicId, syncHeld.tableName, syncHeld.rowKey],
        set: { change, errorCode: row.errorCode },
      });
  }
  const settled = [...done.map(({ change }) => change), ...(retryHeld ? ownerless.keys() : [])];
  for (const change of settled) {
    if (!held.has(identity(change))) continue;
    await tx
      .delete(syncHeld)
      .where(
        and(
          eq(syncHeld.tableName, change.table),
          sql`${syncHeld.rowKey} = ${JSON.stringify(change.key)}::jsonb`,
        ),
      );
  }
  if (retryHeld) {
    const repairs = await settle(tx, clinicId);
    notes.push(...repairs.audit);
    relogs.push(...repairs.relogs);
  }
  // Before the change log, whose lock other writers take after the audit log's.
  await appendAudit(tx, notes);
  // Logged last: this takes the log's lock, which writers take only as they commit.
  const log = (table: string, key: SyncChange['key'], deleted: boolean, at: SQL, local: boolean) =>
    tx.execute(
      sql`select app.record_sync_change(${clinicId}::uuid, ${table},
            ${JSON.stringify(key)}::jsonb, ${deleted}, ${at}, ${local})`,
    );
  for (const { change, key, written, local } of done) {
    if (!written) continue;
    await log(change.table, key, change.deleted, sql`${change.changedAt}::timestamptz`, local);
  }
  // Made here, and later than what they overrule, so that the other side takes them.
  for (const { table, key, deleted, after } of relogs) {
    const at = after
      ? sql`${after}::timestamptz + interval '1 microsecond'`
      : sql`clock_timestamp()`;
    await log(table, key, deleted, at, true);
  }
  const [count] = await rows<{ held: number }>(
    tx,
    sql`select count(*)::int as held from sync_held`,
  );
  return { written: done.filter((one) => one.written).length, held: count?.held ?? 0 };
}

export async function readSyncState(tx: TenantTx) {
  const [state] = await tx.select().from(syncState);
  return (
    state ?? {
      pushedSeq: 0,
      pulledSeq: 0,
      pushedLog: 0,
      pulledLog: 0,
      lastSyncedAt: null,
      peerId: null,
      resend: false,
      clockAheadMs: null,
    }
  );
}

/**
 * Which database this is and how far its two logs go. A hub that has read further than that, or
 * knows it under another ID, is talking to a restored copy.
 */
export async function serverStanding(tx: TenantTx) {
  const [found] = await rows<{ server: string; head: number; logHead: number }>(
    tx,
    sql`select app.server_id() as server,
          (select coalesce(max(seq), 0)::int from sync_changes) as head,
          (select coalesce(max(position), 0)::int from audit_log) as "logHead"`,
  );
  if (!found) throw new Error('No standing');
  return found;
}

export async function saveSyncState(
  tx: TenantTx,
  clinicId: string,
  change: Partial<Omit<typeof syncState.$inferInsert, 'clinicId'>>,
) {
  await tx
    .insert(syncState)
    .values({ clinicId, ...change })
    .onConflictDoUpdate({ target: syncState.clinicId, set: change });
}

/** How far behind the other side is, and what of its changes is waiting here. */
export async function syncStanding(tx: TenantTx) {
  const { pushedSeq, lastSyncedAt, clockAheadMs } = await readSyncState(tx);
  const [count] = await rows<{ unsent: number; held: number }>(
    tx,
    sql`select
          (select count(*)::int from sync_changes where local and seq > ${pushedSeq}) as unsent,
          (select count(*)::int from sync_held) as held`,
  );
  const held = await tx.select().from(syncHeld).orderBy(asc(syncHeld.heldAt)).limit(20);
  return {
    lastSyncedAt,
    clockAheadMs,
    unsent: count?.unsent ?? 0,
    heldCount: count?.held ?? 0,
    held: held.map((row) => {
      // Names of the staff only: the owner may see those, and a patient's is not needed here.
      const data = (row.change as SyncChange).data;
      const name = row.tableName === getTableName(memberships) ? data?.['fullName'] : undefined;
      return {
        table: row.tableName,
        errorCode: row.errorCode,
        heldAt: row.heldAt,
        name: typeof name === 'string' ? name : null,
      };
    }),
  };
}

export async function insertSyncHub(tx: TenantTx, row: typeof syncHubs.$inferInsert) {
  await tx.insert(syncHubs).values(row);
}

export const listSyncHubs = (tx: TenantTx) =>
  tx
    .select({
      id: syncHubs.id,
      name: syncHubs.name,
      createdAt: syncHubs.createdAt,
      lastSeenAt: syncHubs.lastSeenAt,
    })
    .from(syncHubs)
    .where(isNull(syncHubs.revokedAt))
    .orderBy(asc(syncHubs.createdAt), asc(syncHubs.id));

/** Marks the hub with this key as seen. Nothing if there is none, or it was revoked. */
export async function useSyncHubKey(tx: TenantTx, keyHash: string, at: Date) {
  const [hub] = await tx
    .update(syncHubs)
    .set({ lastSeenAt: at })
    .where(and(eq(syncHubs.keyHash, keyHash), isNull(syncHubs.revokedAt)))
    .returning({ id: syncHubs.id });
  return hub?.id;
}

export async function revokeSyncHub(tx: TenantTx, hubId: string, at: Date) {
  const [hub] = await tx
    .update(syncHubs)
    .set({ revokedAt: at })
    .where(and(eq(syncHubs.id, hubId), isNull(syncHubs.revokedAt)))
    .returning({ name: syncHubs.name });
  return hub;
}
