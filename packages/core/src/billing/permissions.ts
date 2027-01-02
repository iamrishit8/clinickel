import type { StaffRole } from '../people.ts';
import type { Permission } from '../permissions.ts';

const counter: readonly StaffRole[] = ['owner', 'receptionist'];
// A pharmacist reads bills; raising them comes with pharmacy sales.
const books: readonly StaffRole[] = [...counter, 'pharmacist', 'accountant'];

export const BILLING_PERMISSIONS = {
  listServices: { action: 'service.list', roles: [...books, 'doctor'] },
  /** A price decides what every patient pays, and a GST rate what is owed on it. */
  saveServices: { action: 'service.save', roles: ['owner'] },
  setGstin: { action: 'tax.set', roles: ['owner'] },
  readBills: { action: 'bill.read', roles: books },
  issueBills: { action: 'bill.issue', roles: counter },
  takePayments: { action: 'payment.take', roles: counter },
  /** Says whether UPI money reached the bank, which the books may see and the desk may not. */
  checkPayments: { action: 'payment.check', roles: [...counter, 'accountant'] },
  /** A credit note takes away what a patient owes, so the desk that takes money cannot write one. */
  cancelBills: { action: 'bill.cancel', roles: ['owner'] },
  /** Only money already held for the patient can be given back. */
  refundMoney: { action: 'payment.refund', roles: counter },
  /** Removes money from the books as never taken, so not for whoever takes it. */
  strikePayments: { action: 'payment.strike', roles: ['owner', 'accountant'] },
  /** Where patients' money goes. */
  setUpiId: { action: 'upi.set', roles: ['owner'] },
  readCash: { action: 'cash.read', roles: [...counter, 'accountant'] },
  /** Whoever handles the drawer counts it. Every count is kept, so one cannot replace another unseen. */
  countCash: { action: 'cash.count', roles: counter },
  /** Rent and salaries are among them, so not for the desk. */
  readExpenses: { action: 'expense.read', roles: ['owner', 'accountant'] },
  /** The desk records only petty cash (`isPettyCash`); the rest is for who keeps the books. */
  recordExpenses: { action: 'expense.record', roles: ['owner', 'accountant', 'receptionist'] },
  payVendors: { action: 'expense.pay', roles: ['owner', 'accountant'] },
  /** The clinic's takings and tax as a whole: for who owns it and who keeps the books. */
  readGst: { action: 'gst.read', roles: ['owner', 'accountant'] },
  /** Files that leave the clinic's system, so each one taken is recorded. */
  exportBooks: { action: 'books.read', roles: ['owner', 'accountant'] },
  strikeExpenses: { action: 'expense.strike', roles: ['owner', 'accountant'] },
  saveVendors: { action: 'vendor.save', roles: ['owner', 'accountant'] },
  setDiscountLimit: { action: 'discount.limit', roles: ['owner'] },
  readDiscounts: { action: 'discount.read', roles: counter },
  askDiscount: { action: 'discount.ask', roles: counter },
  /** The owner, who is past the second factor when the role counts. */
  decideDiscount: { action: 'discount.decide', roles: ['owner'] },
} satisfies Record<string, Permission>;
