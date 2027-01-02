/**
 * Patients' insurance policies, and claims on their bills. A claim, its statuses and the papers a
 * doctor releases to it are only ever added.
 */
import type { ClaimPolicy, ClaimStatus, HolderRelation } from '@clinickel/core';
import { sql } from 'drizzle-orm';
import {
  boolean,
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
import { branches, tenantColumns } from './clinic.ts';
import { patients } from './people.ts';

export const insurancePolicies = pgTable(
  'insurance_policies',
  {
    ...tenantColumns(),
    patientId: uuid('patient_id').notNull(),
    insurer: text('insurer').notNull(),
    tpa: text('tpa'),
    policyNumber: text('policy_number').notNull(),
    memberId: text('member_id'),
    holderName: text('holder_name').notNull(),
    relation: text('relation').$type<HolderRelation>().notNull(),
    employer: text('employer'),
    validFrom: date('valid_from', { mode: 'string' }),
    validTo: date('valid_to', { mode: 'string' }),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    unique('insurance_policies_clinic_id_id').on(table.clinicId, table.id),
    index('insurance_policies_patient').on(table.clinicId, table.patientId),
    foreignKey({
      name: 'insurance_policies_patient_fk',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
  ],
);

export const claims = pgTable(
  'claims',
  {
    ...tenantColumns(),
    patientId: uuid('patient_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    policyId: uuid('policy_id').notNull(),
    /** The policy as it stood when the claim was prepared. */
    policy: jsonb('policy').$type<ClaimPolicy>().notNull(),
    billIds: jsonb('bill_ids').$type<string[]>().notNull(),
    claimedPaise: integer('claimed_paise').notNull(),
    preparedAt: timestamp('prepared_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    unique('claims_clinic_id_id').on(table.clinicId, table.id),
    index('claims_patient').on(table.clinicId, table.patientId),
    foreignKey({
      name: 'claims_patient_fk',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    foreignKey({
      name: 'claims_branch_fk',
      columns: [table.clinicId, table.branchId],
      foreignColumns: [branches.clinicId, branches.id],
    }),
    foreignKey({
      name: 'claims_policy_fk',
      columns: [table.clinicId, table.policyId],
      foreignColumns: [insurancePolicies.clinicId, insurancePolicies.id],
    }),
    check('claims_bills', sql`jsonb_typeof(${table.billIds}) = 'array'`),
    check('claims_amount', sql`${table.claimedPaise} > 0`),
  ],
);

export const claimEvents = pgTable(
  'claim_events',
  {
    ...tenantColumns(),
    claimId: uuid('claim_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    status: text('status').$type<ClaimStatus>().notNull(),
    /** The day it happened, which may be before the day it was entered. */
    date: date('date', { mode: 'string' }).notNull(),
    amountPaise: integer('amount_paise'),
    /** The insurer's own number for the claim. */
    reference: text('reference'),
    note: text('note'),
    at: timestamp('at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('claim_events_claim').on(table.clinicId, table.claimId),
    foreignKey({
      name: 'claim_events_claim_fk',
      columns: [table.clinicId, table.claimId],
      foreignColumns: [claims.clinicId, claims.id],
    }),
    check('claim_events_amount', sql`${table.amountPaise} >= 0`),
  ],
);

/** What a doctor lets go with a claim. The latest for a claim stands; an empty one takes it back. */
export const claimReleases = pgTable(
  'claim_releases',
  {
    ...tenantColumns(),
    claimId: uuid('claim_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    diagnosis: text('diagnosis'),
    prescriptionIds: jsonb('prescription_ids').$type<string[]>().notNull(),
    certificateIds: jsonb('certificate_ids').$type<string[]>().notNull(),
    releasedAt: timestamp('released_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('claim_releases_claim').on(table.clinicId, table.claimId),
    foreignKey({
      name: 'claim_releases_claim_fk',
      columns: [table.clinicId, table.claimId],
      foreignColumns: [claims.clinicId, claims.id],
    }),
  ],
);
