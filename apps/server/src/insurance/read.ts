/** Claims as shown: where each stands is added up from its entries, never stored. */
import type { Claim, ClaimedBill, ClaimRelease } from '@clinickel/contracts';
import { policyCover, type ClaimPolicy } from '@clinickel/core';
import {
  billsByIds,
  claimEventsFor,
  claimReleasesFor,
  creditNotesForBills,
  currentPatients,
  listMemberships,
  type BillRow,
  type ClaimRow,
  type TenantTx,
} from '@clinickel/db';

export const staffNames = async (tx: TenantTx) =>
  new Map((await listMemberships(tx)).map((one) => [one.id, one.fullName]));

export function claimedBill(
  bill: BillRow,
  cancelled: boolean,
  policy: Pick<ClaimPolicy, 'validFrom' | 'validTo'>,
): ClaimedBill {
  return {
    id: bill.id,
    number: bill.number,
    date: bill.date,
    totalPaise: bill.totalPaise,
    cancelled,
    cover: policyCover(policy, bill.date),
  };
}

/** `clinical`: whether the reader may see the diagnosis. */
export async function shownClaims(
  tx: TenantTx,
  rows: ClaimRow[],
  clinical: boolean,
): Promise<Claim[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const billIds = rows.flatMap((row) => row.billIds);
  const bills = new Map((await billsByIds(tx, billIds)).map((one) => [one.id, one]));
  const cancelled = new Set((await creditNotesForBills(tx, billIds)).map((one) => one.billId));
  const events = await claimEventsFor(tx, ids);
  const releases = await claimReleasesFor(tx, ids);
  const staff = await staffNames(tx);
  const patients = new Map(
    (await currentPatients(tx, [...new Set(rows.map((row) => row.patientId))])).map((one) => [
      one.id,
      one.fullName,
    ]),
  );

  return rows.map((row) => {
    const history = events
      .filter((one) => one.claimId === row.id)
      .map((one) => ({
        status: one.status,
        date: one.date,
        amountPaise: one.amountPaise,
        reference: one.reference,
        note: one.note,
        by: staff.get(one.membershipId) ?? null,
        at: one.at.toISOString(),
      }));
    const latest = releases.filter((one) => one.claimId === row.id).at(-1);
    const release: ClaimRelease | null = latest
      ? {
          by: staff.get(latest.membershipId) ?? null,
          at: latest.releasedAt.toISOString(),
          diagnosis: clinical ? latest.diagnosis : null,
          prescriptions: latest.prescriptionIds.length,
          certificates: latest.certificateIds.length,
        }
      : null;
    return {
      id: row.id,
      patientId: row.patientId,
      patientName: patients.get(row.patientId) ?? null,
      preparedAt: row.preparedAt.toISOString(),
      preparedBy: staff.get(row.membershipId) ?? null,
      policy: row.policy,
      bills: row.billIds.flatMap((id) => {
        const bill = bills.get(id);
        return bill ? [claimedBill(bill, cancelled.has(id), row.policy)] : [];
      }),
      claimedPaise: row.claimedPaise,
      status: history.at(-1)?.status ?? 'prepared',
      history,
      release,
    };
  });
}
