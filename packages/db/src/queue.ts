/** Reads and writes of the queue. All run inside a tenant transaction. */
import { and, asc, desc, eq, gte, inArray, isNull, lt, type SQL } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { queueEntries, waitingScreens } from './schema/index.ts';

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

/** Visits on which the person was seen, latest first. Pass every record of theirs. */
export const visitsSeen = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select()
    .from(queueEntries)
    .where(and(inArray(queueEntries.patientId, patientIds), eq(queueEntries.status, 'done')))
    .orderBy(desc(queueEntries.date), desc(queueEntries.checkedInAt));

/** One doctor's tokens at one branch from `since` up to, but not on, `before`; latest date first. */
export const doctorQueueBetween = (
  tx: TenantTx,
  where: { branchId: string; membershipId: string; since: string; before: string },
) =>
  tx
    .select()
    .from(queueEntries)
    .where(
      and(
        eq(queueEntries.branchId, where.branchId),
        eq(queueEntries.membershipId, where.membershipId),
        gte(queueEntries.date, where.since),
        lt(queueEntries.date, where.before),
      ),
    )
    .orderBy(desc(queueEntries.date));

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

export type ScreenRow = typeof waitingScreens.$inferSelect;

/** The screens of one branch that are still on, oldest first. */
export const screensAt = (tx: TenantTx, branchId: string) =>
  tx
    .select()
    .from(waitingScreens)
    .where(and(eq(waitingScreens.branchId, branchId), isNull(waitingScreens.revokedAt)))
    .orderBy(asc(waitingScreens.createdAt), asc(waitingScreens.id));

export async function findScreen(tx: TenantTx, id: string) {
  const [row] = await tx.select().from(waitingScreens).where(eq(waitingScreens.id, id));
  return row;
}

export async function insertScreen(tx: TenantTx, screen: typeof waitingScreens.$inferInsert) {
  const [row] = await tx.insert(waitingScreens).values(screen).returning();
  if (!row) throw new Error('No screen was saved');
  return row;
}

export const revokeScreen = (tx: TenantTx, id: string) =>
  tx
    .update(waitingScreens)
    .set({ revokedAt: new Date(), updatedAt: new Date() })
    .where(eq(waitingScreens.id, id));
