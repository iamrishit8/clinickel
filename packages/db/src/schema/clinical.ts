/** What doctors record about patients: the summary's lists and visit notes. */
import { type InkStroke, CLINICAL_KINDS, END_REASONS, NOTE_SECTIONS } from '@clinickel/core';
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

/**
 * One section of what a doctor wrote about a visit. A row a section, named by what it is about,
 * so that two servers writing apart meet in one row and other sections are untouched.
 */
export const visitNotes = pgTable(
  'visit_notes',
  {
    ...tenantColumns(),
    patientId: uuid('patient_id').notNull(),
    /** The doctor who wrote it. Each writes their own. */
    membershipId: uuid('membership_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    section: text('section', { enum: NOTE_SECTIONS }).notNull(),
    text: text('text').notNull(),
  },
  (table) => [
    unique('visit_notes_one').on(
      table.clinicId,
      table.patientId,
      table.membershipId,
      table.date,
      table.section,
    ),
    foreignKey({
      name: 'visit_notes_patient',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    check('visit_notes_section', sql`${table.section} in (${oneOf(NOTE_SECTIONS)})`),
  ],
);

/**
 * A ledger of handwriting: each save adds the strokes drawn and names those rubbed out. Nothing
 * drawn is ever changed or removed.
 */
export const inkEntries = pgTable(
  'ink_entries',
  {
    ...tenantColumns(),
    patientId: uuid('patient_id').notNull(),
    /** The doctor who wrote it. */
    membershipId: uuid('membership_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    added: jsonb('added').$type<InkStroke[]>().notNull(),
    erased: jsonb('erased').$type<string[]>().notNull(),
  },
  (table) => [
    foreignKey({
      name: 'ink_entries_patient',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    index('ink_entries_patient_id').on(table.clinicId, table.patientId),
  ],
);
