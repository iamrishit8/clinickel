/** Money the clinic pays out: expenses, vendors and the payments made to them. */
import { z } from 'zod';
import { MAX_BILL_PAISE, MAX_MONEY_REASON, MAX_PAYMENT_REFERENCE } from './billing.ts';

export const EXPENSE_CATEGORIES = [
  'medicines',
  'supplies',
  'lab',
  'rent',
  'salaries',
  'utilities',
  'maintenance',
  'other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_PAY_METHODS = ['cash', 'upi', 'bank', 'cheque', 'card'] as const;
export type ExpensePayMethod = (typeof EXPENSE_PAY_METHODS)[number];

export const MAX_VENDOR_NAME = 100;
export const MAX_EXPENSE_DESCRIPTION = 200;
export const MAX_VENDOR_BILL_NUMBER = 40;

const amount = z.int().min(1).max(MAX_BILL_PAISE);
const reason = z.string().trim().min(3).max(MAX_MONEY_REASON);

export const saveVendorInput = z.strictObject({
  /** Absent to add one. */
  vendorId: z.uuid().optional(),
  name: z.string().trim().min(2).max(MAX_VENDOR_NAME),
  phone: z
    .string()
    .trim()
    .regex(/^\+?\d{8,15}$/)
    .nullable(),
  /** Its check digit is tested by the rules. */
  gstin: z.string().trim().toUpperCase().length(15).nullable(),
  active: z.boolean(),
});

const payment = z.strictObject({
  method: z.enum(EXPENSE_PAY_METHODS),
  amountPaise: amount,
  /** Transaction, cheque or slip number. */
  reference: z.string().trim().min(1).max(MAX_PAYMENT_REFERENCE).optional(),
  /** Absent means today. Cash is always today's, out of the drawer. */
  paidOn: z.iso.date().optional(),
});

export const recordExpenseInput = z.strictObject({
  branchId: z.uuid(),
  /** Absent for a small expense with no vendor, which is paid in full there and then. */
  vendorId: z.uuid().optional(),
  category: z.enum(EXPENSE_CATEGORIES),
  description: z.string().trim().min(3).max(MAX_EXPENSE_DESCRIPTION),
  /** The vendor's own bill number. */
  billNumber: z.string().trim().min(1).max(MAX_VENDOR_BILL_NUMBER).optional(),
  /** The date on the bill; absent means today. */
  billDate: z.iso.date().optional(),
  /** What is owed, GST included. */
  amountPaise: amount,
  /** The GST within the amount, as the vendor's bill shows it. */
  gstPaise: z.int().min(0).max(MAX_BILL_PAISE),
  /** What is paid now, in full or in part. */
  payment: payment.optional(),
});

export const payExpenseInput = payment.extend({ expenseId: z.uuid(), branchId: z.uuid() });

/** An entry made by mistake: an expense, or one payment of one. */
export const strikeExpenseInput = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('expense'), id: z.uuid(), reason }),
  z.strictObject({ kind: z.literal('payment'), id: z.uuid(), reason }),
]);

export const expensesInput = z.strictObject({
  /** `YYYY-MM`; absent means this month. */
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
});

export interface Vendor {
  id: string;
  name: string;
  phone: string | null;
  gstin: string | null;
  active: boolean;
  /** Owed on all this vendor's bills. */
  duePaise: number;
}

export interface Struck {
  reason: string;
  by: string | null;
  at: string;
}

export interface ExpensePayment {
  id: string;
  method: ExpensePayMethod;
  amountPaise: number;
  reference: string | null;
  date: string;
  paidBy: string | null;
  struck: Struck | null;
}

export interface Expense {
  id: string;
  branchId: string;
  vendorId: string | null;
  vendorName: string | null;
  vendorGstin: string | null;
  category: ExpenseCategory;
  description: string;
  billNumber: string | null;
  billDate: string;
  amountPaise: number;
  gstPaise: number;
  paidPaise: number;
  /** Nothing is due on a struck-off expense. */
  duePaise: number;
  recordedBy: string | null;
  recordedAt: string;
  struck: Struck | null;
  payments: ExpensePayment[];
}

export interface ExpenseBook {
  today: string;
  month: string;
  /** Bills dated in the month, latest first. */
  expenses: Expense[];
  /** Every bill still owed, of any month, oldest first. */
  owed: Expense[];
  vendors: Vendor[];
  /** The branches the person works at. */
  branches: { id: string; name: string }[];
  /** Of the month's bills, struck-off ones left out. */
  totalPaise: number;
  totalDuePaise: number;
}

export type SaveVendorInput = z.infer<typeof saveVendorInput>;
export type RecordExpenseInput = z.infer<typeof recordExpenseInput>;
export type PayExpenseInput = z.infer<typeof payExpenseInput>;
export type StrikeExpenseInput = z.infer<typeof strikeExpenseInput>;
