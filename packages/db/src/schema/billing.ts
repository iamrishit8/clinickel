/** The price list, GST registrations, bills and payments. Bills, payments and the checks on them are only ever added: money
 * is a ledger. */
import type {
  BillDocument,
  BillLineInput,
  DiscountRole,
  BillLine,
  BillSheet,
  GstRate,
  PaymentMethod,
  ServiceKind,
} from '@clinickel/core';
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
    /** Already taken off each line and the totals. */
    discountPaise: integer('discount_paise').notNull().default(0),
    discountReason: text('discount_reason'),
    /** The owner's approval it was issued on. */
    discountRequestId: uuid('discount_request_id'),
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

/** A branch's UPI ID: where its patients' money goes. */
export const upiAccounts = pgTable(
  'upi_accounts',
  {
    clinicId: uuid('clinic_id')
      .notNull()
      .references(() => clinics.id),
    branchId: uuid('branch_id').notNull(),
    upiId: text('upi_id'),
    ...timestamps(),
  },
  (table) => [
    primaryKey({ columns: [table.clinicId, table.branchId] }),
    foreignKey({
      name: 'upi_accounts_branch_fk',
      columns: [table.clinicId, table.branchId],
      foreignColumns: [branches.clinicId, branches.id],
    }),
  ],
);

/** Money received. With no bill it is an advance. */
export const payments = pgTable(
  'payments',
  {
    ...tenantColumns(),
    patientId: uuid('patient_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    billId: uuid('bill_id'),
    method: text('method').$type<PaymentMethod>().notNull(),
    amountPaise: integer('amount_paise').notNull(),
    reference: text('reference'),
    /** The reference in the UPI QR code, where one was shown. */
    upiRequest: text('upi_request'),
    /** Nobody had seen the money arrive when this was recorded. */
    toVerify: boolean('to_verify').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    unique('payments_clinic_id_id').on(table.clinicId, table.id),
    index('payments_day').on(table.clinicId, table.date),
    index('payments_patient').on(table.clinicId, table.patientId),
    index('payments_bill').on(table.clinicId, table.billId),
    foreignKey({
      name: 'payments_patient_fk',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    foreignKey({
      name: 'payments_branch_fk',
      columns: [table.clinicId, table.branchId],
      foreignColumns: [branches.clinicId, branches.id],
    }),
    foreignKey({
      name: 'payments_bill_fk',
      columns: [table.clinicId, table.billId],
      foreignColumns: [bills.clinicId, bills.id],
    }),
    check('payments_amount', sql`${table.amountPaise} > 0`),
    check('payments_method', sql`${table.method} in ('cash', 'upi', 'card')`),
  ],
);

/** Advance put towards a bill. No money moves. */
export const advanceUses = pgTable(
  'advance_uses',
  {
    ...tenantColumns(),
    patientId: uuid('patient_id').notNull(),
    billId: uuid('bill_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    amountPaise: integer('amount_paise').notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('advance_uses_patient').on(table.clinicId, table.patientId),
    index('advance_uses_bill').on(table.clinicId, table.billId),
    foreignKey({
      name: 'advance_uses_patient_fk',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    foreignKey({
      name: 'advance_uses_bill_fk',
      columns: [table.clinicId, table.billId],
      foreignColumns: [bills.clinicId, bills.id],
    }),
    check('advance_uses_amount', sql`${table.amountPaise} > 0`),
  ],
);

/** What someone found on looking for UPI money. The latest one stands. */
export const paymentChecks = pgTable(
  'payment_checks',
  {
    ...tenantColumns(),
    paymentId: uuid('payment_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    received: boolean('received').notNull(),
    /** Set where the payment was struck off as entered by mistake. */
    reason: text('reason'),
    checkedAt: timestamp('checked_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('payment_checks_payment').on(table.clinicId, table.paymentId),
    foreignKey({
      name: 'payment_checks_payment_fk',
      columns: [table.clinicId, table.paymentId],
      foreignColumns: [payments.clinicId, payments.id],
    }),
  ],
);

/** A bill cancelled. The bill is not touched; the note takes back all it charged. */
export const creditNotes = pgTable(
  'credit_notes',
  {
    ...tenantColumns(),
    billId: uuid('bill_id').notNull(),
    patientId: uuid('patient_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    series: text('series').notNull(),
    financialYear: text('financial_year').notNull(),
    sequence: integer('sequence').notNull(),
    number: text('number').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull(),
    reason: text('reason').notNull(),
    totalPaise: integer('total_paise').notNull(),
    taxablePaise: integer('taxable_paise').notNull(),
    cgstPaise: integer('cgst_paise').notNull(),
    sgstPaise: integer('sgst_paise').notNull(),
  },
  (table) => [
    unique('credit_notes_number').on(
      table.clinicId,
      table.series,
      table.financialYear,
      table.sequence,
    ),
    // Not unique: the hub and the cloud may each cancel a bill before either hears of the other.
    index('credit_notes_bill').on(table.clinicId, table.billId),
    index('credit_notes_day').on(table.clinicId, table.date),
    foreignKey({
      name: 'credit_notes_bill_fk',
      columns: [table.clinicId, table.billId],
      foreignColumns: [bills.clinicId, bills.id],
    }),
    foreignKey({
      name: 'credit_notes_patient_fk',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    check(
      'credit_notes_totals',
      sql`${table.totalPaise} = ${table.taxablePaise} + ${table.cgstPaise} + ${table.sgstPaise}`,
    ),
  ],
);

/** Money given back to a patient from what was held for them. */
export const refunds = pgTable(
  'refunds',
  {
    ...tenantColumns(),
    patientId: uuid('patient_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    method: text('method').$type<PaymentMethod>().notNull(),
    amountPaise: integer('amount_paise').notNull(),
    reference: text('reference'),
    reason: text('reason').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    refundedAt: timestamp('refunded_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('refunds_day').on(table.clinicId, table.date),
    index('refunds_patient').on(table.clinicId, table.patientId),
    foreignKey({
      name: 'refunds_patient_fk',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    foreignKey({
      name: 'refunds_branch_fk',
      columns: [table.clinicId, table.branchId],
      foreignColumns: [branches.clinicId, branches.id],
    }),
    check('refunds_amount', sql`${table.amountPaise} > 0`),
    check('refunds_method', sql`${table.method} in ('cash', 'upi', 'card')`),
  ],
);

/** The cash in a branch's drawer at the start of a day. Only ever added; the latest stands. */
export const cashOpenings = pgTable(
  'cash_openings',
  {
    ...tenantColumns(),
    branchId: uuid('branch_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    openingPaise: integer('opening_paise').notNull(),
    /** What the last count left, where there was one. */
    carriedPaise: integer('carried_paise'),
    reason: text('reason'),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('cash_openings_day').on(table.clinicId, table.date),
    foreignKey({
      name: 'cash_openings_branch_fk',
      columns: [table.clinicId, table.branchId],
      foreignColumns: [branches.clinicId, branches.id],
    }),
    check('cash_openings_amount', sql`${table.openingPaise} >= 0`),
    check(
      'cash_openings_reason',
      sql`${table.carriedPaise} is null or ${table.openingPaise} = ${table.carriedPaise} or ${table.reason} is not null`,
    ),
  ],
);

/** The drawer counted, with what the ledgers said then. Only ever added; the latest stands. */
export const cashCounts = pgTable(
  'cash_counts',
  {
    ...tenantColumns(),
    branchId: uuid('branch_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    openingPaise: integer('opening_paise').notNull(),
    receivedPaise: integer('received_paise').notNull(),
    returnedPaise: integer('returned_paise').notNull(),
    paidOutPaise: integer('paid_out_paise').notNull().default(0),
    countedPaise: integer('counted_paise').notNull(),
    reason: text('reason'),
    countedAt: timestamp('counted_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('cash_counts_day').on(table.clinicId, table.date),
    foreignKey({
      name: 'cash_counts_branch_fk',
      columns: [table.clinicId, table.branchId],
      foreignColumns: [branches.clinicId, branches.id],
    }),
    check('cash_counts_amount', sql`${table.countedPaise} >= 0`),
    check(
      'cash_counts_reason',
      sql`${table.countedPaise} = ${table.openingPaise} + ${table.receivedPaise} - ${table.returnedPaise} - ${table.paidOutPaise} or ${table.reason} is not null`,
    ),
  ],
);

/** The largest discount a role may give unasked, as a percent of the bill. */
export const discountLimits = pgTable(
  'discount_limits',
  {
    clinicId: uuid('clinic_id')
      .notNull()
      .references(() => clinics.id),
    role: text('role').$type<DiscountRole>().notNull(),
    maxPercent: integer('max_percent').notNull(),
    ...timestamps(),
  },
  (table) => [
    primaryKey({ columns: [table.clinicId, table.role] }),
    check('discount_limits_percent', sql`${table.maxPercent} between 0 and 100`),
  ],
);

/** A bill with a discount, waiting for the owner. Only ever added. */
export const discountRequests = pgTable(
  'discount_requests',
  {
    ...tenantColumns(),
    patientId: uuid('patient_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    /** What the bill is to hold, as it was asked for. */
    asked: jsonb('asked').$type<BillLineInput[]>().notNull(),
    items: jsonb('items').$type<string[]>().notNull(),
    grossPaise: integer('gross_paise').notNull(),
    discountPaise: integer('discount_paise').notNull(),
    reason: text('reason').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    askedAt: timestamp('asked_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    unique('discount_requests_clinic_id_id').on(table.clinicId, table.id),
    foreignKey({
      name: 'discount_requests_patient_fk',
      columns: [table.clinicId, table.patientId],
      foreignColumns: [patients.clinicId, patients.id],
    }),
    foreignKey({
      name: 'discount_requests_branch_fk',
      columns: [table.clinicId, table.branchId],
      foreignColumns: [branches.clinicId, branches.id],
    }),
    index('discount_requests_day').on(table.clinicId, table.date),
    check(
      'discount_requests_amount',
      sql`${table.discountPaise} > 0 and ${table.discountPaise} <= ${table.grossPaise}`,
    ),
  ],
);

/** The owner's answers. Only ever added. */
export const discountDecisions = pgTable(
  'discount_decisions',
  {
    ...tenantColumns(),
    requestId: uuid('request_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    approved: boolean('approved').notNull(),
    decidedAt: timestamp('decided_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    foreignKey({
      name: 'discount_decisions_request_fk',
      columns: [table.clinicId, table.requestId],
      foreignColumns: [discountRequests.clinicId, discountRequests.id],
    }),
    index('discount_decisions_request').on(table.clinicId, table.requestId),
  ],
);
