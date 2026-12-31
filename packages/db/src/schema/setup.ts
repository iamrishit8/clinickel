/** What a clinic sets up for itself. */
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  integer,
  pgTable,
  smallint,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { branches, tenantColumns } from './clinic.ts';
import { memberships } from './identity.ts';

export const openingPeriods = pgTable(
  'opening_periods',
  {
    ...tenantColumns(),
    branchId: uuid('branch_id').notNull(),
    /** 1 is Monday. */
    day: smallint('day').notNull(),
    /** `HH:MM`, so that text order is time order. */
    opens: text('opens').notNull(),
    closes: text('closes').notNull(),
  },
  (table) => [
    foreignKey({
      name: 'opening_periods_branch',
      columns: [table.clinicId, table.branchId],
      foreignColumns: [branches.clinicId, branches.id],
    }),
    unique('opening_periods_start').on(table.clinicId, table.branchId, table.day, table.opens),
    check('opening_periods_day', sql`${table.day} between 1 and 7`),
    check('opening_periods_order', sql`${table.closes} > ${table.opens}`),
  ],
);

export const doctorProfiles = pgTable(
  'doctor_profiles',
  {
    ...tenantColumns(),
    membershipId: uuid('membership_id').notNull(),
    qualifications: text('qualifications'),
    /** Money is whole paise. */
    consultationFeePaise: integer('consultation_fee_paise').notNull(),
    followUpFeePaise: integer('follow_up_fee_paise').notNull(),
    followUpDays: integer('follow_up_days').notNull(),
  },
  (table) => [
    foreignKey({
      name: 'doctor_profiles_membership',
      columns: [table.clinicId, table.membershipId],
      foreignColumns: [memberships.clinicId, memberships.id],
    }),
    unique('doctor_profiles_member').on(table.clinicId, table.membershipId),
    check(
      'doctor_profiles_amounts',
      sql`${table.consultationFeePaise} >= 0 and ${table.followUpFeePaise} >= 0 and ${table.followUpDays} >= 0`,
    ),
  ],
);

/** One for each clinic. The name, address and doctors it shows come from their own records. */
export const letterheads = pgTable(
  'letterheads',
  {
    ...tenantColumns(),
    tagline: text('tagline'),
    footer: text('footer'),
    /** A small PNG or JPEG as a data address. */
    logo: text('logo'),
  },
  (table) => [unique('letterheads_clinic').on(table.clinicId)],
);
