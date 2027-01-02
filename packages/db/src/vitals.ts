/** Vital sign readings, which can only be added and read. */
import { desc, eq, inArray } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { vitalReadings } from './schema/index.ts';

export type VitalReadingRow = typeof vitalReadings.$inferSelect;

/** Pass every record of the person (`patientGroup`). Latest measured first, struck ones included. */
export const vitalReadingsFor = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select()
    .from(vitalReadings)
    .where(inArray(vitalReadings.patientId, patientIds))
    .orderBy(desc(vitalReadings.takenAt), desc(vitalReadings.id));

export async function findVitalReading(tx: TenantTx, id: string) {
  const [row] = await tx.select().from(vitalReadings).where(eq(vitalReadings.id, id));
  return row;
}

export async function insertVitalReading(tx: TenantTx, row: typeof vitalReadings.$inferInsert) {
  await tx.insert(vitalReadings).values(row);
}
