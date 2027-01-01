/** Medicines a clinic has added to its own catalogue. */
import { MEDICINE_FORMS, type Salt } from '@clinickel/core';
import { sql } from 'drizzle-orm';
import { check, jsonb, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core';
import { tenantColumns } from './clinic.ts';
import { oneOf } from './sql.ts';

/** Taken off the list, never deleted: what was prescribed from it keeps its own words. */
export const medicines = pgTable(
  'medicines',
  {
    ...tenantColumns(),
    brand: text('brand'),
    salts: jsonb('salts').$type<Salt[]>().notNull(),
    form: text('form', { enum: MEDICINE_FORMS }).notNull(),
    addedBy: uuid('added_by').notNull(),
    removedAt: timestamp('removed_at', { withTimezone: true }),
  },
  (table) => [
    unique('medicines_clinic_id_id').on(table.clinicId, table.id),
    check('medicines_form', sql`${table.form} in (${oneOf(MEDICINE_FORMS)})`),
    check('medicines_salts', sql`jsonb_array_length(${table.salts}) > 0`),
  ],
);
