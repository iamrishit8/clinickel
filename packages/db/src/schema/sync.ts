/**
 * What sync between a hub and the cloud needs. `sync_changes` is written by triggers on every
 * synced table; the rest is written by sync itself. None of these tables is synced.
 */
import {
  bigint,
  boolean,
  index,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { tenantColumns } from './clinic.ts';

const when = (name: string) => timestamp(name, { withTimezone: true });

/**
 * One entry per record, holding when it last changed and in which order, not what it holds: the
 * record is read when it is sent. So the log stays the size of the data however long an outage.
 */
export const syncChanges = pgTable(
  'sync_changes',
  {
    // Not a reference: a clinic's own row may be the last to arrive.
    clinicId: uuid('clinic_id').notNull(),
    tableName: text('table_name').notNull(),
    rowKey: jsonb('row_key').notNull(),
    seq: bigint('seq', { mode: 'number' }).notNull(),
    deleted: boolean('deleted').notNull(),
    changedAt: when('changed_at').notNull(),
    /** Made here, rather than received. A hub sends only these. */
    local: boolean('local').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.clinicId, table.tableName, table.rowKey] }),
    unique('sync_changes_seq').on(table.clinicId, table.seq),
  ],
);

/** A change that arrived and could not yet be applied. Tried again after later ones. */
export const syncHeld = pgTable(
  'sync_held',
  {
    clinicId: uuid('clinic_id').notNull(),
    tableName: text('table_name').notNull(),
    rowKey: jsonb('row_key').notNull(),
    change: jsonb('change').notNull(),
    /** The Postgres error code, never its message, which quotes the row. */
    errorCode: text('error_code').notNull(),
    heldAt: when('held_at').notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.clinicId, table.tableName, table.rowKey] })],
);

/** How far this hub has got. */
export const syncState = pgTable('sync_state', {
  clinicId: uuid('clinic_id').primaryKey(),
  /** Last of its own changes the cloud has acknowledged. */
  pushedSeq: bigint('pushed_seq', { mode: 'number' }).notNull().default(0),
  /** Last of the cloud's changes applied here. */
  pulledSeq: bigint('pulled_seq', { mode: 'number' }).notNull().default(0),
  /** The same two cursors for the audit log, which counts positions of its own. */
  pushedLog: bigint('pushed_log', { mode: 'number' }).notNull().default(0),
  pulledLog: bigint('pulled_log', { mode: 'number' }).notNull().default(0),
  lastSyncedAt: when('last_synced_at'),
  /** The cloud's server ID. Another one means its database was restored or replaced. */
  peerId: uuid('peer_id'),
  /** Set after that, until everything here has been sent to it again, not only what was made here. */
  resend: boolean('resend').notNull().default(false),
  /** How far this hub's clock is ahead of the cloud's, as last measured; negative if behind. */
  clockAheadMs: bigint('clock_ahead_ms', { mode: 'number' }),
});

/** Cloud side: the hubs allowed to sync a clinic. Only the hash of each key is kept. */
export const syncHubs = pgTable(
  'sync_hubs',
  {
    ...tenantColumns(),
    name: text('name').notNull(),
    keyHash: text('key_hash').notNull(),
    lastSeenAt: when('last_seen_at'),
    revokedAt: when('revoked_at'),
  },
  (table) => [
    index('sync_hubs_key').on(table.clinicId, table.keyHash),
    unique('sync_hubs_clinic_id_id').on(table.clinicId, table.id),
  ],
);
