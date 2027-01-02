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
  /** Where patients' money goes. */
  setUpiId: { action: 'upi.set', roles: ['owner'] },
} satisfies Record<string, Permission>;
