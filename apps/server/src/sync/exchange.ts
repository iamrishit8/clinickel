/**
 * One round of two-way sync, run by the hub: take the cloud's changes, send its own, then do the
 * same with the audit log, so that whatever arrived has its entry by the end of the round. Each
 * page is saved with how far it got, so a round cut off anywhere carries on from there.
 *
 * A cloud restored from a backup has lost what came after it, and numbers new changes from where
 * the backup stopped. The hub notices and starts again from the beginning, sending all it holds.
 */
import {
  applyChanges,
  auditEntriesAfter,
  changesAfter,
  readSyncState,
  receiveAuditEntries,
  saveSyncState,
  type AuditPageOut,
  type ChangePage,
  type Database,
  type SyncChange,
  type TenantTx,
} from '@clinickel/db';

export interface CloudPage extends ChangePage {
  /** The cloud's server ID, the ends of its two logs, and its clock. */
  server: string;
  head: number;
  logHead: number;
  now: string;
}

export interface CloudLink {
  pull(after: number): Promise<CloudPage>;
  /** Resolves only once the cloud has saved them. `more` says another page follows. */
  push(changes: SyncChange[], more: boolean): Promise<{ held: number }>;
  pullLog(after: number): Promise<AuditPageOut>;
  /** Resolves only once the cloud has saved them. */
  pushLog(entries: string[]): Promise<void>;
}

export interface SyncResult {
  received: number;
  sent: number;
  /** Changes waiting on either side. Above zero, hub and cloud do not match. */
  held: number;
  /** Audit entries new to the hub, and those it sent. */
  logReceived: number;
  logSent: number;
}

export async function syncOnce(
  database: Database,
  clinicId: string,
  cloud: CloudLink,
  clock: () => number = Date.now,
): Promise<SyncResult> {
  const inClinic = <T>(work: (tx: TenantTx) => Promise<T>) => database.withTenant(clinicId, work);
  const state = () => inClinic((tx) => readSyncState(tx));

  let received = 0;
  let heldHere = 0;
  // The cloud's first, so that what it has already replaced is not sent to it.
  for (let more = true; more;) {
    const at = await state();
    const asked = clock();
    const page = await cloud.pull(at.pulledSeq);
    // The cloud read its clock about half way through the request.
    const clockAheadMs = Math.round((asked + clock()) / 2 - Date.parse(page.now));
    const restored =
      (at.peerId !== null && at.peerId !== page.server) ||
      page.head < at.pulledSeq ||
      page.logHead < at.pulledLog;
    if (restored) {
      const fromTheStart = { pushedSeq: 0, pulledSeq: 0, pushedLog: 0, pulledLog: 0 };
      await inClinic((tx) =>
        saveSyncState(tx, clinicId, { ...fromTheStart, resend: true, peerId: page.server }),
      );
      continue;
    }
    const applied = await inClinic(async (tx) => {
      const result = await applyChanges(tx, clinicId, page.changes, { retryHeld: !page.more });
      await saveSyncState(tx, clinicId, {
        pulledSeq: page.next,
        peerId: page.server,
        clockAheadMs,
      });
      return result;
    });
    received += applied.written;
    heldHere = applied.held;
    more = page.more;
  }

  let sent = 0;
  let heldThere = 0;
  for (let more = true; more;) {
    const { pushedSeq, resend } = await state();
    const page = await inClinic((tx) => changesAfter(tx, { after: pushedSeq, localOnly: !resend }));
    // Sent even when empty: the cloud then tries again what it is holding.
    heldThere = (await cloud.push(page.changes, page.more)).held;
    await inClinic((tx) => saveSyncState(tx, clinicId, { pushedSeq: page.next }));
    sent += page.changes.length;
    more = page.more;
  }

  // The cloud's log includes what this hub sent it before; those are already here.
  let logReceived = 0;
  for (let more = true; more;) {
    const page = await cloud.pullLog((await state()).pulledLog);
    logReceived += await inClinic(async (tx) => {
      const { written } = await receiveAuditEntries(tx, page.entries);
      await saveSyncState(tx, clinicId, { pulledLog: page.next });
      return written;
    });
    more = page.more;
  }

  let logSent = 0;
  for (let more = true; more;) {
    const { pushedLog, resend, peerId } = await state();
    const page = await inClinic((tx) =>
      auditEntriesAfter(tx, {
        after: pushedLog,
        localOnly: !resend,
        // Its own are not news to it, and it refuses them.
        excludeOrigin: resend ? (peerId ?? undefined) : undefined,
      }),
    );
    if (page.entries.length > 0) await cloud.pushLog(page.entries);
    await inClinic((tx) => saveSyncState(tx, clinicId, { pushedLog: page.next }));
    logSent += page.entries.length;
    more = page.more;
  }

  await inClinic((tx) => saveSyncState(tx, clinicId, { lastSyncedAt: new Date(), resend: false }));
  return { received, sent, held: heldHere + heldThere, logReceived, logSent };
}
