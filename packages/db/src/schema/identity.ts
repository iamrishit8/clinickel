/** Who may sign in, and what each is in a clinic. */
import { STAFF_ROLES } from '@clinickel/core';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { branches, clinics, tenantColumns } from './clinic.ts';
import { id } from './columns.ts';
import { oneOf } from './sql.ts';

/**
 * A phone number that signs in, shared by every clinic that person works at, so
 * it holds nothing a clinic could change for another. Rows are made only by
 * `app.user_id_for_phone` and never altered. A clinic sees those of its own staff.
 */
export const users = pgTable('users', {
  id: id(),
  phone: text('phone').notNull().unique('users_phone'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** A person as one clinic knows them. */
export const memberships = pgTable(
  'memberships',
  {
    ...tenantColumns(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    fullName: text('full_name').notNull(),
    roles: text('roles', { enum: STAFF_ROLES }).array().notNull(),
    registrationNumber: text('registration_number'),
    /** Works at every branch. Otherwise at those in `membership_branches`. */
    allBranches: boolean('all_branches').notNull().default(true),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    unique('memberships_clinic_id_id').on(table.clinicId, table.id),
    unique('memberships_clinic_id_user_id').on(table.clinicId, table.userId),
    // For the policy on `users`.
    index('memberships_user_id').on(table.userId),
    check(
      'memberships_roles',
      sql`cardinality(${table.roles}) > 0 and ${table.roles} <@ array[${oneOf(STAFF_ROLES)}]`,
    ),
    check(
      'memberships_doctor_registration',
      sql`not ('doctor' = any(${table.roles})) or ${table.registrationNumber} is not null`,
    ),
  ],
);

export const membershipBranches = pgTable(
  'membership_branches',
  {
    clinicId: uuid('clinic_id')
      .notNull()
      .references(() => clinics.id),
    membershipId: uuid('membership_id').notNull(),
    branchId: uuid('branch_id').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.clinicId, table.membershipId, table.branchId] }),
    foreignKey({
      name: 'membership_branches_membership',
      columns: [table.clinicId, table.membershipId],
      foreignColumns: [memberships.clinicId, memberships.id],
    }),
    foreignKey({
      name: 'membership_branches_branch',
      columns: [table.clinicId, table.branchId],
      foreignColumns: [branches.clinicId, branches.id],
    }),
  ],
);
