/** Reads and writes of late-doctor alerts. All run inside a tenant transaction. */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { delayMessages, delayNotices } from './schema/index.ts';

export type DelayNoticeRow = typeof delayNotices.$inferSelect;
export type DelayMessageRow = typeof delayMessages.$inferSelect;

/** One date's notices at a branch, oldest first. */
export const delayNoticesOn = (tx: TenantTx, branchId: string, date: string) =>
  tx
    .select()
    .from(delayNotices)
    .where(and(eq(delayNotices.branchId, branchId), eq(delayNotices.date, date)))
    .orderBy(asc(delayNotices.createdAt), asc(delayNotices.id));

/** The messages of these notices, oldest first. */
export async function delayMessagesOf(tx: TenantTx, noticeIds: string[]) {
  if (noticeIds.length === 0) return [];
  return tx
    .select()
    .from(delayMessages)
    .where(inArray(delayMessages.noticeId, noticeIds))
    .orderBy(asc(delayMessages.createdAt), asc(delayMessages.id));
}

export async function findDelayMessage(tx: TenantTx, id: string) {
  const [row] = await tx.select().from(delayMessages).where(eq(delayMessages.id, id)).for('update');
  return row;
}

export async function insertDelayNotice(tx: TenantTx, notice: typeof delayNotices.$inferInsert) {
  await tx.insert(delayNotices).values(notice);
}

export async function insertDelayMessages(
  tx: TenantTx,
  messages: (typeof delayMessages.$inferInsert)[],
) {
  if (messages.length > 0) await tx.insert(delayMessages).values(messages);
}

export async function updateDelayMessage(
  tx: TenantTx,
  id: string,
  values: Partial<typeof delayMessages.$inferInsert>,
) {
  await tx
    .update(delayMessages)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(delayMessages.id, id));
}
