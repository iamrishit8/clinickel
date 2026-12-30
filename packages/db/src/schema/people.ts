import { SEXES } from '@clinickel/core';
import { sql } from 'drizzle-orm';
import { check, date, index, pgTable, text, unique } from 'drizzle-orm/pg-core';
import { tenantColumns } from './clinic.ts';
import { oneOf } from './sql.ts';

export const patients = pgTable(
  'patients',
  {
    ...tenantColumns(),
    fullName: text('full_name').notNull(),
    /** Not unique: a family often shares one number. */
    phone: text('phone').notNull(),
    sex: text('sex', { enum: SEXES }).notNull(),
    dateOfBirth: date('date_of_birth'),
    preferredLanguage: text('preferred_language').notNull().default('en'),
  },
  (table) => [
    unique('patients_clinic_id_id').on(table.clinicId, table.id),
    index('patients_clinic_id_phone').on(table.clinicId, table.phone),
    check('patients_sex', sql`${table.sex} in (${oneOf(SEXES)})`),
  ],
);
