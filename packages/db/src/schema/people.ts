import { SEXES, STAFF_ROLES } from '@clinickel/core';
import { sql } from 'drizzle-orm';
import { boolean, check, date, index, pgTable, text, unique } from 'drizzle-orm/pg-core';
import { tenantColumns } from './clinic.ts';

// Constants of our own, written into the SQL because a constraint takes no parameters.
const oneOf = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(', '));

export const staffMembers = pgTable(
  'staff_members',
  {
    ...tenantColumns(),
    fullName: text('full_name').notNull(),
    phone: text('phone').notNull(),
    role: text('role', { enum: STAFF_ROLES }).notNull(),
    registrationNumber: text('registration_number'),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    unique('staff_members_clinic_id_id').on(table.clinicId, table.id),
    unique('staff_members_clinic_id_phone').on(table.clinicId, table.phone),
    check('staff_members_role', sql`${table.role} in (${oneOf(STAFF_ROLES)})`),
  ],
);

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
