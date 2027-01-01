/** Prescriptions not yet signed. Signing will keep versions of these (5.7). */
import type { PrescriptionLine, SafetyOverride } from '@clinickel/core';
import { sql } from 'drizzle-orm';
import {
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
