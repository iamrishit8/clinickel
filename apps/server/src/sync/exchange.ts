/**
 * One round of two-way sync, run by the hub: take the cloud's changes, then send its own. Each
 * page is saved with how far it got, so a round cut off anywhere carries on from there.
 */
import {
  applyChanges,
  changesAfter,
  readSyncState,
  saveSyncState,
  type ChangePage,
  type Database,
  type SyncChange,
  type TenantTx,
} from '@clinickel/db';

export interface CloudLink {
  pull(after: number): Promise<ChangePage>;
  /** Resolves only once the cloud has saved them. `more` says another page follows. */
  push(changes: SyncChange[], more: boolean): Promise<{ held: number }>;
}

export interface SyncResult {
  received: number;
  sent: number;
  /** Changes waiting on either side. Above zero, hub and cloud do not match. */
  held: number;
}

export async function syncOnce(
  database: Database,
  clinicId: string,
  cloud: CloudLink,
): Promise<SyncResult> {
  const inClinic = <T>(work: (tx: TenantTx) => Promise<T>) => database.withTenant(clinicId, work);
  const state = () => inClinic((tx) => readSyncState(tx));

  let received = 0;
  let heldHere = 0;
  // The cloud's first, so that what it has already replaced is not sent to it.
  for (let more = true; more;) {
    const page = await cloud.pull((await state()).pulledSeq);
    const applied = await inClinic(async (tx) => {
      const result = await applyChanges(tx, clinicId, page.changes, { retryHeld: !page.more });
      await saveSyncState(tx, clinicId, { pulledSeq: page.next });
      return result;
    });
    received += applied.written;
    heldHere = applied.held;
    more = page.more;
  }

  let sent = 0;
  let heldThere = 0;
  for (let more = true; more;) {
    const { pushedSeq } = await state();
    const page = await inClinic((tx) => changesAfter(tx, { after: pushedSeq, localOnly: true }));
    // Sent even when empty: the cloud then tries again what it is holding.
    heldThere = (await cloud.push(page.changes, page.more)).held;
    await inClinic((tx) => saveSyncState(tx, clinicId, { pushedSeq: page.next }));
    sent += page.changes.length;
    more = page.more;
  }

  await inClinic((tx) => saveSyncState(tx, clinicId, { lastSyncedAt: new Date() }));
  return { received, sent, held: heldHere + heldThere };
}
