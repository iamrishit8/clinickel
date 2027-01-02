/** What is paid on a bill and held in advance, added up from the ledgers. */
import type { PaymentState } from '@clinickel/contracts';
import { advanceHeld, billStanding } from '@clinickel/core';
import {
  advanceUsesForBills,
  advanceUsesFrom,
  checksOn,
  patientGroup,
  paymentsForBills,
  paymentsFrom,
  type BillRow,
  type PaymentRow,
  type TenantTx,
} from '@clinickel/db';

export interface StatedPayment extends PaymentRow {
  state: PaymentState;
}

export async function withState(tx: TenantTx, rows: PaymentRow[]): Promise<StatedPayment[]> {
  // Oldest first, so the latest check is the one kept.
  const checked = new Map(
    (
      await checksOn(
        tx,
        rows.map((row) => row.id),
      )
    ).map((one) => [one.paymentId, one.received]),
  );
  return rows.map((row) => {
    const received = checked.get(row.id);
    let state: PaymentState = row.toVerify ? 'to-verify' : 'received';
    if (received !== undefined) state = received ? 'received' : 'not-received';
    return { ...row, state };
  });
}

const sum = (rows: readonly { amountPaise: number }[]) =>
  rows.reduce((total, row) => total + row.amountPaise, 0);

export async function standingOf(tx: TenantTx, bill: BillRow) {
  const paid = await withState(tx, await paymentsForBills(tx, [bill.id]));
  return billStanding(bill.totalPaise, paid, sum(await advanceUsesForBills(tx, [bill.id])));
}

/** The person's advance, across records merged into one (`patientGroup`). */
export async function advanceOf(tx: TenantTx, patientId: string) {
  const patientIds = (await patientGroup(tx, patientId)).map((record) => record.id);
  const advances = await withState(
    tx,
    (await paymentsFrom(tx, patientIds)).filter((row) => row.billId === null),
  );
  const heldPaise = advanceHeld(advances, sum(await advanceUsesFrom(tx, patientIds)));
  return { patientIds, advances, heldPaise };
}
