/** When doctors see patients, and when they do not. */
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  jsonb,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { branches, tenantColumns } from './clinic.ts';
import { memberships } from './identity.ts';

/**
 * A doctor's week at a branch, kept in one row so that it is saved, synced and merged as a whole:
 * sessions from two sides can never be mixed into an overlapping week.
 */
export const doctorSchedules = pgTable(
  'doctor_schedules',
  {
    ...tenantColumns(),
    membershipId: uuid('membership_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    sessions: jsonb('sessions')
      .$type<
        {
          day: number;
          starts: string;
          ends: string;
          slotMinutes: number;
          walkInQuota: number;
          onlineQuota: number;
        }[]
      >()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: 'doctor_schedules_membership',
      columns: [table.clinicId, table.membershipId],
      foreignColumns: [memberships.clinicId, memberships.id],
    }),
    foreignKey({
      name: 'doctor_schedules_branch',
      columns: [table.clinicId, table.branchId],
      foreignColumns: [branches.clinicId, branches.id],
    }),
    unique('doctor_schedules_place').on(table.clinicId, table.membershipId, table.branchId),
  ],
);

/** Days with no sessions. A cancelled one is kept, so that the cancelling reaches every server. */
export const holidays = pgTable(
  'holidays',
  {
    ...tenantColumns(),
    /** Null for every branch. */
    branchId: uuid('branch_id'),
    /** Null for every doctor. */
    membershipId: uuid('membership_id'),
    fromDate: date('from_date', { mode: 'string' }).notNull(),
    toDate: date('to_date', { mode: 'string' }).notNull(),
    reason: text('reason').notNull(),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    foreignKey({
      name: 'holidays_branch',
      columns: [table.clinicId, table.branchId],
      foreignColumns: [branches.clinicId, branches.id],
    }),
    foreignKey({
      name: 'holidays_membership',
      columns: [table.clinicId, table.membershipId],
      foreignColumns: [memberships.clinicId, memberships.id],
    }),
    check('holidays_order', sql`${table.toDate} >= ${table.fromDate}`),
  ],
);
