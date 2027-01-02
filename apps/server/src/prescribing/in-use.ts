/** What signed prescriptions say the patient is taking. */
import { medicinesInUse, visitKey } from '@clinickel/core';
import { patientGroup, signedFor, type TenantTx } from '@clinickel/db';

/** `except` leaves out one doctor's prescription of one visit, on the record in use. */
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
  const left = except && visitKey({ patientId, ...except });
  return medicinesInUse(
    rows.filter((row) => visitKey(row) !== left),
    today,
  );
}
