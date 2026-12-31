/** What the transaction pipeline writes beside every change. */
import { sql } from 'drizzle-orm';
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
import { clinics, tenantColumns } from './clinic.ts';
import { id } from './columns.ts';

const clinicId = () =>
  uuid('clinic_id')
    .notNull()
    .references(() => clinics.id);
const when = (name: string) => timestamp(name, { withTimezone: true });

/**
 * Append-only. The database numbers and chains the entries itself, one chain for each server that
 * writes them. Entries received by sync are kept exactly as their origin wrote them.
 */
export const auditLog = pgTable(
  'audit_log',
  {
    id: id(),
    clinicId: clinicId(),
    // These six are set by a trigger; whatever is sent is overwritten, except when receiving.
    /** The server that wrote the entry, whose chain it is part of. */
    origin: uuid('origin').notNull().default('00000000-0000-0000-0000-000000000000'),
    /** Written here, not received. Never sent to another. */
    local: boolean('local').notNull().default(true),
    /** The order of arrival in this database. Never sent to another. */
    position: bigint('position', { mode: 'number' }).notNull().default(0),
    seq: bigint('seq', { mode: 'number' }).notNull().default(0),
    prevHash: text('prev_hash').notNull().default(''),
    hash: text('hash').notNull().default(''),
    occurredAt: when('occurred_at').notNull().defaultNow(),
    actorKind: text('actor_kind', { enum: ['staff', 'system'] }).notNull(),
    actorId: uuid('actor_id'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    before: jsonb('before_data'),
    after: jsonb('after_data'),
    requestId: text('request_id'),
  },
  (table) => [
    unique('audit_log_clinic_id_position').on(table.clinicId, table.position),
    // Not unique: two entries with one number are both kept, and the chain check reports them.
    index('audit_log_chain').on(table.clinicId, table.origin, table.seq),
    index('audit_log_actor').on(table.clinicId, table.actorId, table.occurredAt, table.position),
    index('audit_log_entity').on(table.clinicId, table.entityId, table.occurredAt, table.position),
    index('audit_log_time').on(table.clinicId, table.occurredAt, table.position),
  ],
);

/** Something that happened, saved with the change and acted on afterwards. */
export const outboxEvents = pgTable('outbox_events', {
  ...tenantColumns(),
  type: text('type').notNull(),
  payload: jsonb('payload').notNull(),
  processedAt: when('processed_at'),
});

/** Writes already done, so that a repeated request is answered, not repeated. */
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    clinicId: clinicId(),
    key: uuid('key').notNull(),
    action: text('action').notNull(),
    actorId: uuid('actor_id'),
    requestHash: text('request_hash').notNull(),
    result: jsonb('result'),
    createdAt: when('created_at')
      .notNull()
      .default(sql`now()`),
  },
  (table) => [primaryKey({ columns: [table.clinicId, table.key] })],
);
