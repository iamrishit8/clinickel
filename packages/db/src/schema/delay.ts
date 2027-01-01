/**
 * Telling patients a doctor is late. Both tables belong to the server that sends, as a waiting-room
 * screen does, and are not synced.
 */
import { DELAY_MESSAGE_STATUSES, DELAY_NOT_SENT } from '@clinickel/core';
import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { branches, tenantColumns } from './clinic.ts';
import { memberships } from './identity.ts';
import { patients } from './people.ts';
import { oneOf } from './sql.ts';

/** What was told about one session of one doctor. Each change is a new one. */
export const delayNotices = pgTable(
  'delay_notices',
  {
    ...tenantColumns(),
    branchId: uuid('branch_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    /** `HH:MM`, or null where the doctor had no sessions that day. */
    session: text('session'),
    minutes: integer('minutes').notNull(),
  },
  (table) => [
    foreignKey({
      name: 'delay_notices_branch',
      columns: [table.clinicId, table.branchId],
      foreignColumns: [branches.clinicId, branches.id],
    }),
    foreignKey({
      name: 'delay_notices_membership',
      columns: [table.clinicId, table.membershipId],
      foreignColumns: [memberships.clinicId, memberships.id],
    }),
    unique('delay_notices_clinic_id').on(table.clinicId, table.id),
    index('delay_notices_day').on(table.clinicId, table.branchId, table.date),
    check('delay_notices_minutes', sql`${table.minutes} >= 0`),
  ],
);

/** One message for one expected patient, and what became of it. */
export const delayMessages = pgTable(
  'delay_messages',
  {
    ...tenantColumns(),
    noticeId: uuid('notice_id').notNull(),
    patientId: uuid('patient_id').notNull(),
    /** One of the two: a booking not yet arrived, or a token. */
    appointmentId: uuid('appointment_id'),
    queueEntryId: uuid('queue_entry_id'),
    body: text('body').notNull(),
    status: text('status', { enum: DELAY_MESSAGE_STATUSES }).notNull(),
    why: text('why', { enum: DELAY_NOT_SENT }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    foreignKey({
      name: 'delay_messages_notice',
      columns: [table.clinicId, table.noticeId],
      foreignColumns: [delayNotices.clinicId, delayNotices.id],
    }),
    foreignKey({
      name: 'delay_messages_patient',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    index('delay_messages_notice_id').on(table.clinicId, table.noticeId),
    check('delay_messages_status', sql`${table.status} in (${oneOf(DELAY_MESSAGE_STATUSES)})`),
    check('delay_messages_why', sql`${table.why} in (${oneOf(DELAY_NOT_SENT)})`),
    check(
      'delay_messages_of',
      sql`(${table.appointmentId} is null) <> (${table.queueEntryId} is null)`,
    ),
  ],
);
