/** When doctors see patients, when they do not, and who is booked. */
import { APPOINTMENT_CHANNELS, APPOINTMENT_STATUSES, CANCEL_REASONS } from '@clinickel/core';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { branches, tenantColumns } from './clinic.ts';
import { memberships } from './identity.ts';
import { patients } from './people.ts';
import { oneOf } from './sql.ts';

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

/**
 * One booking ahead. It keeps its date and time rather than a session, so that changing a week
 * does not orphan it. No constraint stops two in one slot: two sides apart may both book it, and
 * neither booking may be refused when they meet.
 */
export const appointments = pgTable(
  'appointments',
  {
    ...tenantColumns(),
    /** As booked: read it across merged records. */
    patientId: uuid('patient_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    /** `HH:MM`, in the clinic's own time. */
    time: text('time').notNull(),
    status: text('status', { enum: APPOINTMENT_STATUSES }).notNull().default('booked'),
    channel: text('channel', { enum: APPOINTMENT_CHANNELS }).notNull(),
    cancelReason: text('cancel_reason', { enum: CANCEL_REASONS }),
  },
  (table) => [
    foreignKey({
      name: 'appointments_patient',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    foreignKey({
      name: 'appointments_branch',
      columns: [table.clinicId, table.branchId],
      foreignColumns: [branches.clinicId, branches.id],
    }),
    foreignKey({
      name: 'appointments_membership',
      columns: [table.clinicId, table.membershipId],
      foreignColumns: [memberships.clinicId, memberships.id],
    }),
    unique('appointments_clinic_id').on(table.clinicId, table.id),
    index('appointments_day').on(table.clinicId, table.date),
    index('appointments_patient_date').on(table.clinicId, table.patientId, table.date),
    check('appointments_status', sql`${table.status} in (${oneOf(APPOINTMENT_STATUSES)})`),
    check('appointments_channel', sql`${table.channel} in (${oneOf(APPOINTMENT_CHANNELS)})`),
    check('appointments_cancel_reason', sql`${table.cancelReason} in (${oneOf(CANCEL_REASONS)})`),
  ],
);
