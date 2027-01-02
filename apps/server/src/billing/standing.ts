/** What is paid on a bill and held for a patient, added up from the ledgers. */
import type { PaymentState } from '@clinickel/contracts';
import { billStanding, moneyHeld, refundable } from '@clinickel/core';
import {
  advanceUsesForBills,
  advanceUsesFrom,
  billsFor,
  checksOn,
  creditNotesForBills,
  patientGroup,
  paymentsForBills,
  paymentsFrom,
  refundsFor,
  type BillRow,
  type PaymentRow,
  type TenantTx,
} from '@clinickel/db';

export interface StatedPayment extends PaymentRow {
  state: PaymentState;
  struckReason: string | null;
}

export async function withState(tx: TenantTx, rows: PaymentRow[]): Promise<StatedPayment[]> {
  // Oldest first, so the latest check is the one kept.
  const checked = new Map(
    (
      await checksOn(
        tx,
        rows.map((row) => row.id),
      )
    ).map((one) => [one.paymentId, one]),
  );
  return rows.map((row) => {
    const check = checked.get(row.id);
    let state: PaymentState = row.toVerify ? 'to-verify' : 'received';
    if (check?.received) state = 'received';
    else if (check) state = check.reason === null ? 'not-received' : 'struck-off';
    return { ...row, state, struckReason: check?.reason ?? null };
  });
}

const sum = (rows: readonly { amountPaise: number }[]) =>
  rows.reduce((total, row) => total + row.amountPaise, 0);

/** Where each of these bills stands, in the order given. */
export async function standings(tx: TenantTx, rows: BillRow[]) {
  const ids = rows.map((row) => row.id);
  const paid = await withState(tx, await paymentsForBills(tx, ids));
  const used = await advanceUsesForBills(tx, ids);
  const notes = await creditNotesForBills(tx, ids);
  return rows.map((bill) => {
    const payments = paid.filter((one) => one.billId === bill.id);
    const creditNote = notes.find((one) => one.billId === bill.id);
    const standing = billStanding(
      bill.totalPaise,
      payments,
      sum(used.filter((one) => one.billId === bill.id)),
      creditNote !== undefined,
    );
    return { bill, payments, creditNote, standing };
  });
}

/** The person's money, across records merged into one (`patientGroup`). */
export async function moneyOf(tx: TenantTx, patientId: string) {
  const patientIds = (await patientGroup(tx, patientId)).map((record) => record.id);
  const advances = await withState(
    tx,
    (await paymentsFrom(tx, patientIds)).filter((row) => row.billId === null),
  );
  const bills = await standings(tx, await billsFor(tx, patientIds));
  const refunds = await refundsFor(tx, patientIds);
  const heldPaise = moneyHeld({
    advances,
    usedPaise: sum(await advanceUsesFrom(tx, patientIds)),
    overpaidPaise: bills.reduce((total, one) => total + one.standing.overpaidPaise, 0),
    refundedPaise: sum(refunds),
  });
  const unverifiedPaise =
    sum(advances.filter((one) => one.state === 'to-verify')) +
    bills.reduce(
      (total, { standing }) => total + Math.min(standing.toVerifyPaise, standing.overpaidPaise),
      0,
    );
  const refundablePaise = refundable(heldPaise, unverifiedPaise);
  return { patientIds, advances, bills, refunds, heldPaise, refundablePaise };
}
