/** A person's standing readings, whichever of their records each was made on. */
import { standingReadings, todayInIndia, weightFor } from '@clinickel/core';
import { patientGroup, vitalReadingsFor, type TenantTx } from '@clinickel/db';

export async function readingsOf(tx: TenantTx, patientId: string) {
  const records = await patientGroup(tx, patientId);
  return standingReadings(
    await vitalReadingsFor(
      tx,
      records.map((record) => record.id),
    ),
  );
}

/** The weight to print on a child's prescription of `date`, if one was measured lately. */
export async function recentWeight(tx: TenantTx, patientId: string, date: string) {
  const readings = await readingsOf(tx, patientId);
  return weightFor(
    readings.map((row) => ({ date: todayInIndia(row.takenAt), weightKg: row.weightKg })),
    date,
  );
}
