/** What the owner should be told is wrong with the hub. Pure: the facts are gathered elsewhere. */

export const HUB_LIMITS = {
  /** A backup is made daily, so two days means one was missed. */
  backupOldMs: 48 * 3_600_000,
  /** A round runs every few seconds; an hour without one is more than a passing drop. */
  syncStaleMs: 3_600_000,
  /** Room for an update and the copy of the database it keeps. */
  lowDiskBytes: 5 * 1024 ** 3,
  /** More than requests and ordinary drift can account for. */
  clockWrongMs: 2 * 60_000,
} as const;

export type HubWarning =
  | 'backup_off'
  | 'backup_never'
  | 'backup_old'
  | 'backup_not_copied'
  | 'backup_one_place'
  | 'sync_off'
  | 'sync_never'
  | 'sync_stale'
  | 'clock_wrong'
  | 'update_failed'
  | 'disk_low';

export interface HubFacts {
  checkedAt: string;
  backup: { on: boolean; secondPlace: boolean; last: { at: string; copied: boolean } | null };
  update: { failed: string | null } | null;
  freeBytes: number | null;
  sync: { on: boolean; lastSyncedAt: string | null; clockAheadMs: number | null };
}

export function hubWarnings(facts: HubFacts): HubWarning[] {
  const { backup, sync, update, freeBytes } = facts;
  const age = (at: string) => Date.parse(facts.checkedAt) - Date.parse(at);
  const found: HubWarning[] = [];

  if (!backup.on) found.push('backup_off');
  else {
    if (!backup.last) found.push('backup_never');
    else if (age(backup.last.at) > HUB_LIMITS.backupOldMs) found.push('backup_old');
    if (!backup.secondPlace) found.push('backup_one_place');
    else if (backup.last && !backup.last.copied) found.push('backup_not_copied');
  }

  if (!sync.on) found.push('sync_off');
  else if (!sync.lastSyncedAt) found.push('sync_never');
  else if (age(sync.lastSyncedAt) > HUB_LIMITS.syncStaleMs) found.push('sync_stale');

  if (sync.on && Math.abs(sync.clockAheadMs ?? 0) > HUB_LIMITS.clockWrongMs) {
    found.push('clock_wrong');
  }

  if (update?.failed) found.push('update_failed');
  if (freeBytes !== null && freeBytes < HUB_LIMITS.lowDiskBytes) found.push('disk_low');
  return found;
}
