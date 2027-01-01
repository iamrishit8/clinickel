/** Allergies, conditions and medicines a doctor has recorded for a patient. */
import { CLINICAL_KINDS, END_REASONS } from '@clinickel/core';
import { sql } from 'drizzle-orm';
import { check, foreignKey, index, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { tenantColumns } from './clinic.ts';
import { patients } from './people.ts';
import { oneOf } from './sql.ts';

/** A ledger: an entry is ended by adding another that names it, never by changing it. */
export const clinicalEntries = pgTable(
  'clinical_entries',
  {
    ...tenantColumns(),
    patientId: uuid('patient_id').notNull(),
    kind: text('kind', { enum: CLINICAL_KINDS }).notNull(),
    name: text('name'),
    note: text('note'),
    endsId: uuid('ends_id'),
    endedReason: text('ended_reason', { enum: END_REASONS }),
    recordedBy: uuid('recorded_by').notNull(),
  },
  (table) => [
    unique('clinical_entries_clinic_id_id').on(table.clinicId, table.id),
    foreignKey({
      name: 'clinical_entries_patient',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    foreignKey({
      name: 'clinical_entries_ends',
      columns: [table.clinicId, table.endsId],
      foreignColumns: [table.clinicId, table.id],
    }),
    index('clinical_entries_patient_id').on(table.clinicId, table.patientId),
    check('clinical_entries_kind', sql`${table.kind} in (${oneOf(CLINICAL_KINDS)})`),
    check('clinical_entries_reason', sql`${table.endedReason} in (${oneOf(END_REASONS)})`),
    check(
      'clinical_entries_ending',
      sql`(${table.endsId} is null) = (${table.endedReason} is null)`,
    ),
    check(
      'clinical_entries_named',
      sql`(${table.kind} = 'no_known_allergies') = (${table.name} is null)`,
    ),
  ],
);
