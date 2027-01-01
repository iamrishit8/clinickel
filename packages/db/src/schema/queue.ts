/** Who has arrived and where they have got to. */
import { PRIORITIES, QUEUE_STATUSES, SCREEN_LANGUAGES } from '@clinickel/core';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { branches, tenantColumns } from './clinic.ts';
import { memberships } from './identity.ts';
import { patients } from './people.ts';
import { appointments } from './schedule.ts';
import { oneOf } from './sql.ts';

/**
 * One token. No constraint stops two with one number: if two servers ever both gave it, neither
 * patient may be lost when they meet.
 */
export const queueEntries = pgTable(
  'queue_entries',
  {
    ...tenantColumns(),
    /** As checked in: read it across merged records. */
    patientId: uuid('patient_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    number: integer('number').notNull(),
    status: text('status', { enum: QUEUE_STATUSES }).notNull().default('waiting'),
    priority: text('priority', { enum: PRIORITIES }).notNull().default('none'),
    /** Why a person set or removed it. Null where only the age rule has spoken. */
    priorityReason: text('priority_reason'),
    /** Was called before their number, which the fairness rule counts. */
    wentAhead: boolean('went_ahead').notNull().default(false),
    appointmentId: uuid('appointment_id'),
    checkedInAt: timestamp('checked_in_at', { withTimezone: true }).notNull().defaultNow(),
    vitalsAt: timestamp('vitals_at', { withTimezone: true }),
    consultingAt: timestamp('consulting_at', { withTimezone: true }),
    doneAt: timestamp('done_at', { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: 'queue_entries_patient',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    foreignKey({
      name: 'queue_entries_branch',
      columns: [table.clinicId, table.branchId],
      foreignColumns: [branches.clinicId, branches.id],
    }),
    foreignKey({
      name: 'queue_entries_membership',
      columns: [table.clinicId, table.membershipId],
      foreignColumns: [memberships.clinicId, memberships.id],
    }),
    foreignKey({
      name: 'queue_entries_appointment',
      columns: [table.clinicId, table.appointmentId],
      foreignColumns: [appointments.clinicId, appointments.id],
    }),
    index('queue_entries_day').on(table.clinicId, table.branchId, table.date),
    index('queue_entries_patient_id').on(table.clinicId, table.patientId),
    check('queue_entries_status', sql`${table.status} in (${oneOf(QUEUE_STATUSES)})`),
    check('queue_entries_priority', sql`${table.priority} in (${oneOf(PRIORITIES)})`),
    // An emergency is always someone's judgement, and says why.
    check(
      'queue_entries_emergency',
      sql`${table.priority} <> 'emergency' or ${table.priorityReason} is not null`,
    ),
    check('queue_entries_number', sql`${table.number} > 0`),
  ],
);

/**
 * A display allowed to read one branch's board. It belongs to the server it was set up on, as a
 * signed-in device does, and is not synced. Turned off, never removed.
 */
export const waitingScreens = pgTable(
  'waiting_screens',
  {
    ...tenantColumns(),
    branchId: uuid('branch_id').notNull(),
    secretHash: text('secret_hash').notNull(),
    languages: text('languages', { enum: SCREEN_LANGUAGES }).notNull(),
    showNames: boolean('show_names').notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: 'waiting_screens_branch',
      columns: [table.clinicId, table.branchId],
      foreignColumns: [branches.clinicId, branches.id],
    }),
    check('waiting_screens_languages', sql`${table.languages} in (${oneOf(SCREEN_LANGUAGES)})`),
  ],
);
