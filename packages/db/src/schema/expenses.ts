/** Vendors, and the money paid out: expenses, payments and strike-offs are only ever added. */
import type { ExpenseCategory, ExpensePayMethod } from '@clinickel/core';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { branches, tenantColumns } from './clinic.ts';

export const vendors = pgTable(
  'vendors',
  {
    ...tenantColumns(),
    name: text('name').notNull(),
    phone: text('phone'),
    gstin: text('gstin'),
    active: boolean('active').notNull().default(true),
  },
  (table) => [unique('vendors_clinic_id_id').on(table.clinicId, table.id)],
);

export const expenses = pgTable(
  'expenses',
  {
    ...tenantColumns(),
    branchId: uuid('branch_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    vendorId: uuid('vendor_id'),
    /** As it was when the bill was recorded, whatever the vendor's record says later. */
    vendorGstin: text('vendor_gstin'),
    category: text('category').$type<ExpenseCategory>().notNull(),
    description: text('description').notNull(),
    billNumber: text('bill_number'),
    billDate: date('bill_date', { mode: 'string' }).notNull(),
    amountPaise: integer('amount_paise').notNull(),
    gstPaise: integer('gst_paise').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    unique('expenses_clinic_id_id').on(table.clinicId, table.id),
    index('expenses_bill_date').on(table.clinicId, table.billDate),
    foreignKey({
      name: 'expenses_branch_fk',
      columns: [table.clinicId, table.branchId],
      foreignColumns: [branches.clinicId, branches.id],
    }),
    foreignKey({
      name: 'expenses_vendor_fk',
      columns: [table.clinicId, table.vendorId],
      foreignColumns: [vendors.clinicId, vendors.id],
    }),
    check('expenses_amount', sql`${table.amountPaise} > 0`),
    check('expenses_gst', sql`${table.gstPaise} between 0 and ${table.amountPaise}`),
  ],
);

export const expensePayments = pgTable(
  'expense_payments',
  {
    ...tenantColumns(),
    expenseId: uuid('expense_id').notNull(),
    /** The branch whose drawer cash came out of. */
    branchId: uuid('branch_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    method: text('method').$type<ExpensePayMethod>().notNull(),
    amountPaise: integer('amount_paise').notNull(),
    reference: text('reference'),
    date: date('date', { mode: 'string' }).notNull(),
    paidAt: timestamp('paid_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    unique('expense_payments_clinic_id_id').on(table.clinicId, table.id),
    index('expense_payments_day').on(table.clinicId, table.date),
    index('expense_payments_expense').on(table.clinicId, table.expenseId),
    foreignKey({
      name: 'expense_payments_expense_fk',
      columns: [table.clinicId, table.expenseId],
      foreignColumns: [expenses.clinicId, expenses.id],
    }),
    foreignKey({
      name: 'expense_payments_branch_fk',
      columns: [table.clinicId, table.branchId],
      foreignColumns: [branches.clinicId, branches.id],
    }),
    check('expense_payments_amount', sql`${table.amountPaise} > 0`),
    check(
      'expense_payments_method',
      sql`${table.method} in ('cash', 'upi', 'bank', 'cheque', 'card')`,
    ),
  ],
);

/** An expense or a payment entered by mistake: it stays, and counts for nothing. */
export const expenseStrikes = pgTable(
  'expense_strikes',
  {
    ...tenantColumns(),
    expenseId: uuid('expense_id'),
    paymentId: uuid('payment_id'),
    membershipId: uuid('membership_id').notNull(),
    reason: text('reason').notNull(),
    struckAt: timestamp('struck_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    foreignKey({
      name: 'expense_strikes_expense_fk',
      columns: [table.clinicId, table.expenseId],
      foreignColumns: [expenses.clinicId, expenses.id],
    }),
    foreignKey({
      name: 'expense_strikes_payment_fk',
      columns: [table.clinicId, table.paymentId],
      foreignColumns: [expensePayments.clinicId, expensePayments.id],
    }),
    check('expense_strikes_one', sql`num_nonnulls(${table.expenseId}, ${table.paymentId}) = 1`),
  ],
);
