/** A clinic's own medicines. */
import { asc, eq, isNull } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { medicines } from './schema/index.ts';

export type MedicineRow = typeof medicines.$inferSelect;

/** Those still offered, in the order they were added. */
export const ownMedicines = (tx: TenantTx) =>
  tx
    .select()
    .from(medicines)
    .where(isNull(medicines.removedAt))
    .orderBy(asc(medicines.createdAt), asc(medicines.id));

export async function findMedicine(tx: TenantTx, id: string) {
  const [row] = await tx.select().from(medicines).where(eq(medicines.id, id)).for('update');
  return row;
}

export async function insertMedicine(tx: TenantTx, row: typeof medicines.$inferInsert) {
  await tx.insert(medicines).values(row);
}

export async function markMedicineRemoved(tx: TenantTx, id: string, at: Date) {
  await tx.update(medicines).set({ removedAt: at, updatedAt: at }).where(eq(medicines.id, id));
}
