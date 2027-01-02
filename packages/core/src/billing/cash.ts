/**
 * Matching the cash drawer against the ledgers, by branch and day. Openings and counts are only
 * ever added, and the latest one stands.
 */
import { countsAsMoney, type PaymentMethod, type PaymentState } from './payments.ts';

export interface CashMovement {
  receivedPaise: number;
  returnedPaise: number;
  /** Cash paid out of the drawer for expenses. */
  paidOutPaise: number;
}

const total = (rows: readonly { amountPaise: number }[]) =>
  rows.reduce((sum, row) => sum + row.amountPaise, 0);

/** Cash that went into and out of the drawer: other ways of paying never touch it. */
export function cashMovement(
  payments: readonly { method: PaymentMethod; amountPaise: number; state: PaymentState }[],
  refunds: readonly { method: PaymentMethod; amountPaise: number }[],
  /** Payments for expenses that stand. */
  paidOut: readonly { method: string; amountPaise: number }[] = [],
): CashMovement {
  return {
    receivedPaise: total(
      payments.filter((one) => one.method === 'cash' && countsAsMoney(one.state)),
    ),
    returnedPaise: total(refunds.filter((one) => one.method === 'cash')),
    paidOutPaise: total(paidOut.filter((one) => one.method === 'cash')),
  };
}

export const expectedCash = (openingPaise: number, moved: CashMovement) =>
  openingPaise + moved.receivedPaise - moved.returnedPaise - moved.paidOutPaise;

/** A difference, either way, is recorded only with its reason. */
export const needsCashReason = (expectedPaise: number | null, foundPaise: number) =>
  expectedPaise !== null && foundPaise !== expectedPaise;

/** Whether the ledgers no longer say what they said when the drawer was counted. */
export const changedSinceCount = (
  count: CashMovement & { openingPaise: number },
  now: CashMovement & { openingPaise: number },
) =>
  count.openingPaise !== now.openingPaise ||
  count.receivedPaise !== now.receivedPaise ||
  count.returnedPaise !== now.returnedPaise ||
  count.paidOutPaise !== now.paidOutPaise;
