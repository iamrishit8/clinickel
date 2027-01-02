/** The price list, GST registrations and bills. A bill is only ever added: money is a ledger. */
import type { BillDocument, BillLine, BillSheet, GstRate, ServiceKind } from '@clinickel/core';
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
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { branches, clinics, tenantColumns } from './clinic.ts';
import { timestamps } from './columns.ts';
import { patients } from './people.ts';

export const services = pgTable(
  'services',
  {
    ...tenantColumns(),
    name: text('name').notNull(),
    kind: text('kind').$type<ServiceKind>().notNull(),
    /** What the patient pays, any GST included. */
    pricePaise: integer('price_paise').notNull(),
    /** Percent; null when exempt. */
    gstRate: integer('gst_rate').$type<GstRate>(),
    taxCode: text('tax_code'),
    /** An item no longer offered is kept: bills name it. */
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    unique('services_clinic_id_id').on(table.clinicId, table.id),
    check('services_price', sql`${table.pricePaise} >= 0`),
  ],
);

/** A branch's GST registration: a GSTIN belongs to one state, so it is kept by branch. */
export const taxRegistrations = pgTable(
  'tax_registrations',
  {
    clinicId: uuid('clinic_id')
      .notNull()
      .references(() => clinics.id),
    branchId: uuid('branch_id').notNull(),
    gstin: text('gstin'),
    ...timestamps(),
  },
  (table) => [
    primaryKey({ columns: [table.clinicId, table.branchId] }),
    foreignKey({
      name: 'tax_registrations_branch_fk',
      columns: [table.clinicId, table.branchId],
      foreignColumns: [branches.clinicId, branches.id],
    }),
  ],
);

export const bills = pgTable(
  'bills',
  {
    ...tenantColumns(),
    patientId: uuid('patient_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    series: text('series').notNull(),
    financialYear: text('financial_year').notNull(),
    sequence: integer('sequence').notNull(),
    number: text('number').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull(),
    document: text('document').$type<BillDocument>().notNull(),
    lines: jsonb('lines').$type<BillLine[]>().notNull(),
    sheet: jsonb('sheet').$type<BillSheet>().notNull(),
    totalPaise: integer('total_paise').notNull(),
    taxablePaise: integer('taxable_paise').notNull(),
    cgstPaise: integer('cgst_paise').notNull(),
    sgstPaise: integer('sgst_paise').notNull(),
  },
  (table) => [
    unique('bills_clinic_id_id').on(table.clinicId, table.id),
    unique('bills_number').on(table.clinicId, table.series, table.financialYear, table.sequence),
    index('bills_day').on(table.clinicId, table.date),
    index('bills_patient').on(table.clinicId, table.patientId, table.issuedAt),
    foreignKey({
      name: 'bills_patient_fk',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    foreignKey({
      name: 'bills_branch_fk',
      columns: [table.clinicId, table.branchId],
      foreignColumns: [branches.clinicId, branches.id],
    }),
    check(
      'bills_totals',
      sql`${table.totalPaise} = ${table.taxablePaise} + ${table.cgstPaise} + ${table.sgstPaise}`,
    ),
    check('bills_lines', sql`jsonb_typeof(${table.lines}) = 'array'`),
  ],
);
