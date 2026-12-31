/** Consent decisions. They can only be added and read. */
import { asc, inArray } from 'drizzle-orm';
import type { TenantTx } from './database.ts';
import { consentEvents } from './schema/index.ts';

export type ConsentEventRow = typeof consentEvents.$inferSelect;

/** Pass every record of the person (`patientGroup`). Oldest first. */
export const consentEventsFor = (tx: TenantTx, patientIds: string[]) =>
  tx
    .select()
    .from(consentEvents)
    .where(inArray(consentEvents.patientId, patientIds))
    .orderBy(asc(consentEvents.createdAt), asc(consentEvents.id));

export async function insertConsentEvent(tx: TenantTx, event: typeof consentEvents.$inferInsert) {
  await tx.insert(consentEvents).values(event);
}
