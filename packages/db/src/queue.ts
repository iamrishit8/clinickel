/** Reads and writes of the queue. All run inside a tenant transaction. */
import { and, asc, eq, type SQL } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { queueEntries } from './schema/index.ts';

export type QueueRow = typeof queueEntries.$inferSelect;

const select = (tx: TenantTx, ...where: SQL[]) =>
  tx
    .select()
    .from(queueEntries)
    .where(and(...where))
    .orderBy(asc(queueEntries.number), asc(queueEntries.checkedInAt), asc(queueEntries.id));

export async function findQueueEntry(tx: TenantTx, id: string) {
  const [row] = await select(tx, eq(queueEntries.id, id));
  return row;
}

/** Everyone who arrived at one branch on one date. */
export const queueOn = (tx: TenantTx, branchId: string, date: string) =>
  select(tx, eq(queueEntries.branchId, branchId), eq(queueEntries.date, date));

/** One date's tokens at every branch. */
export const queueOfDay = (tx: TenantTx, date: string) => select(tx, eq(queueEntries.date, date));

export async function insertQueueEntry(
  tx: TenantTx,
  values: typeof queueEntries.$inferInsert,
): Promise<void> {
  await tx.insert(queueEntries).values(values);
}

export async function updateQueueEntry(
  tx: TenantTx,
  id: string,
  values: Partial<typeof queueEntries.$inferInsert>,
): Promise<void> {
  await tx
    .update(queueEntries)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(queueEntries.id, id));
}
