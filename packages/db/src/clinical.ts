/** Clinical summary entries. They can only be added and read. */
import { asc, eq, inArray } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { clinicalEntries } from './schema/index.ts';

export type ClinicalEntryRow = typeof clinicalEntries.$inferSelect;

/** Pass every record of the person (`patientGroup`). Oldest first. */
export const clinicalEntriesFor = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select()
    .from(clinicalEntries)
    .where(inArray(clinicalEntries.patientId, patientIds))
    .orderBy(asc(clinicalEntries.createdAt), asc(clinicalEntries.id));

export async function findClinicalEntry(tx: TenantTx, id: string) {
  const [row] = await tx.select().from(clinicalEntries).where(eq(clinicalEntries.id, id));
  return row;
}

export async function insertClinicalEntry(
  tx: TenantTx,
  entry: typeof clinicalEntries.$inferInsert,
) {
  await tx.insert(clinicalEntries).values(entry);
}
