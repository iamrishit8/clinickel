/**
 * Money paid out. Expenses, their payments and the striking off of either are only ever added;
 * what is owed is always added up from them.
 */
import type { ExpensePayMethod } from '@clinickel/contracts';

export { EXPENSE_CATEGORIES, EXPENSE_PAY_METHODS } from '@clinickel/contracts';
export type { ExpenseCategory, ExpensePayMethod } from '@clinickel/contracts';

interface PaidOut {
  amountPaise: number;
  struck: unknown;
}

const standing = (payments: readonly PaidOut[]) =>
  payments.reduce((sum, one) => sum + (one.struck ? 0 : one.amountPaise), 0);

/** Where one expense stands. Two servers can each pay it, so more than is owed may show as paid. */
export function expenseStanding(
  amountPaise: number,
  payments: readonly PaidOut[],
  struck: boolean,
): { paidPaise: number; duePaise: number } {
  const paidPaise = standing(payments);
  return { paidPaise, duePaise: struck ? 0 : Math.max(amountPaise - paidPaise, 0) };
}

/**
 * Whether the desk may record this: a small expense paid there and then, in cash from the drawer,
 * in full. Bills to be paid, and money from the bank, are for those who keep the books.
 */
export const isPettyCash = (expense: {
  vendorId?: string | undefined;
  billDate: string;
  today: string;
  amountPaise: number;
  payment?: { method: ExpensePayMethod; amountPaise: number } | undefined;
}) =>
  expense.vendorId === undefined &&
  expense.billDate === expense.today &&
  expense.payment?.method === 'cash' &&
  expense.payment.amountPaise === expense.amountPaise;
