import { SEXES } from '@clinickel/core';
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
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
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
    /** Worked out from an age, so only the year means anything. */
    dateOfBirthEstimated: boolean('date_of_birth_estimated').notNull().default(false),
    preferredLanguage: text('preferred_language').notNull().default('en'),
    /**
     * Set when this record turned out to be a second one for the person it names. Nothing is
     * moved or deleted: what was recorded here stays here, so a wrong merge can be undone.
     */
    mergedIntoId: uuid('merged_into_id'),
    mergedAt: timestamp('merged_at', { withTimezone: true }),
    /** When each field was last changed, in microseconds. Written by a trigger, read by sync. */
    fieldTimes: jsonb('field_times').$type<Record<string, number>>().notNull().default({}),
  },
  (table) => [
    unique('patients_clinic_id_id').on(table.clinicId, table.id),
    index('patients_clinic_id_phone').on(table.clinicId, table.phone),
    foreignKey({
      name: 'patients_merged_into',
      columns: [table.clinicId, table.mergedIntoId],
      foreignColumns: [table.clinicId, table.id],
    }),
    index('patients_clinic_id_merged_into').on(table.clinicId, table.mergedIntoId),
    index('patients_clinic_id_date_of_birth').on(table.clinicId, table.dateOfBirth),
    check('patients_not_into_itself', sql`${table.mergedIntoId} <> ${table.id}`),
    check('patients_sex', sql`${table.sex} in (${oneOf(SEXES)})`),
  ],
);
