/** What signed prescriptions say the patient is taking. */
import { medicinesInUse } from '@clinickel/core';
import { patientGroup, signedFor, type TenantTx } from '@clinickel/db';

/** `except` leaves out one doctor's prescription of one visit. */
export async function prescribedFor(
  tx: TenantTx,
  patientId: string,
  today: string,
  except?: { membershipId: string; date: string },
) {
  const records = await patientGroup(tx, patientId);
  const rows = await signedFor(
    tx,
    records.map((record) => record.id),
  );
  return medicinesInUse(
    rows.filter((row) => row.membershipId !== except?.membershipId || row.date !== except.date),
    today,
  );
}
