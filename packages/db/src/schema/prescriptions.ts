/** Prescriptions: the one being written, and the signed versions made from it. */
import type {
  PrescriptionLine,
  PrescriptionSheet,
  SafetyOverride,
  SafetyReport,
} from '@clinickel/core';
import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { tenantColumns } from './clinic.ts';
import { patients } from './people.ts';

/**
 * One doctor's prescription for a patient on a date, kept whole: lines written apart on two
 * servers must not be put together into a prescription nobody wrote.
 */
export const prescriptions = pgTable(
  'prescriptions',
  {
    ...tenantColumns(),
    patientId: uuid('patient_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    items: jsonb('items').$type<PrescriptionLine[]>().notNull(),
    advice: text('advice').notNull(),
    /** Reasons for prescribing in spite of a safety warning; null where none were given. */
    overrides: jsonb('overrides').$type<SafetyOverride[]>(),
  },
  (table) => [
    unique('prescriptions_one').on(table.clinicId, table.patientId, table.membershipId, table.date),
    // A doctor's own, latest first, for what they usually write.
    index('prescriptions_writer').on(table.clinicId, table.membershipId, table.date),
    foreignKey({
      name: 'prescriptions_patient',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    check('prescriptions_items', sql`jsonb_typeof(${table.items}) = 'array'`),
  ],
);

/**
 * A signed prescription. Rows are only ever added: a correction is the next version. No two servers
 * write the same row, so there is no unique version number to clash when they meet.
 */
export const signedPrescriptions = pgTable(
  'signed_prescriptions',
  {
    ...tenantColumns(),
    patientId: uuid('patient_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    version: integer('version').notNull(),
    signedAt: timestamp('signed_at', { withTimezone: true }).notNull(),
    items: jsonb('items').$type<PrescriptionLine[]>().notNull(),
    advice: text('advice').notNull(),
    overrides: jsonb('overrides').$type<SafetyOverride[]>(),
    safety: jsonb('safety').$type<SafetyReport>().notNull(),
    sheet: jsonb('sheet').$type<PrescriptionSheet>().notNull(),
  },
  (table) => [
    index('signed_prescriptions_patient').on(table.clinicId, table.patientId, table.date),
    foreignKey({
      name: 'signed_prescriptions_patient_fk',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    check('signed_prescriptions_items', sql`jsonb_typeof(${table.items}) = 'array'`),
    check('signed_prescriptions_version', sql`${table.version} >= 1`),
  ],
);
