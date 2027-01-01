import { clinicalEntriesFor, patientGroup, type TenantTx } from '@clinickel/db';

/** Everything recorded for the person in `patientId`, the record in use, and those merged into it. */
export async function factsOf(tx: TenantTx, patientId: string) {
  const records = await patientGroup(tx, patientId);
  const rows = await clinicalEntriesFor(
    tx,
    records.map((record) => record.id),
  );
  return rows.map((row) => ({ ...row, recordedAt: row.createdAt }));
}
