import { describe, expect, it } from 'vitest';
import { HUB_LIMITS, hubWarnings, type HubFacts } from './health.ts';

const now = Date.parse('2026-05-10T12:00:00Z');
const ago = (ms: number) => new Date(now - ms).toISOString();

const well: HubFacts = {
  checkedAt: ago(0),
  backup: { on: true, secondPlace: true, last: { at: ago(3_600_000), copied: true } },
  update: { failed: null },
  freeBytes: HUB_LIMITS.lowDiskBytes,
  sync: { on: true, lastSyncedAt: ago(10_000), clockAheadMs: 0 },
};

describe('hubWarnings', () => {
  it('says nothing about a healthy hub', () => {
    expect(hubWarnings(well)).toEqual([]);
  });

  it.each<[string, Partial<HubFacts>, string[]]>([
    ['no backups', { backup: { ...well.backup, on: false } }, ['backup_off']],
    ['none made yet', { backup: { ...well.backup, last: null } }, ['backup_never']],
    [
      'an old one',
      { backup: { ...well.backup, last: { at: ago(HUB_LIMITS.backupOldMs + 1), copied: true } } },
      ['backup_old'],
    ],
    [
      'a failed copy',
      { backup: { ...well.backup, last: { at: ago(0), copied: false } } },
      ['backup_not_copied'],
    ],
    ['one place only', { backup: { ...well.backup, secondPlace: false } }, ['backup_one_place']],
    ['no cloud', { sync: { on: false, lastSyncedAt: null, clockAheadMs: null } }, ['sync_off']],
    [
      'never synced',
      { sync: { on: true, lastSyncedAt: null, clockAheadMs: null } },
      ['sync_never'],
    ],
    [
      'sync stopped',
      { sync: { ...well.sync, lastSyncedAt: ago(HUB_LIMITS.syncStaleMs + 1) } },
      ['sync_stale'],
    ],
    [
      'a clock well ahead',
      { sync: { ...well.sync, clockAheadMs: HUB_LIMITS.clockWrongMs + 1 } },
      ['clock_wrong'],
    ],
    [
      'a clock well behind',
      { sync: { ...well.sync, clockAheadMs: -HUB_LIMITS.clockWrongMs - 1 } },
      ['clock_wrong'],
    ],
    ['a little drift', { sync: { ...well.sync, clockAheadMs: HUB_LIMITS.clockWrongMs } }, []],
    ['a failed update', { update: { failed: '1.2.0' } }, ['update_failed']],
    ['a full disk', { freeBytes: HUB_LIMITS.lowDiskBytes - 1 }, ['disk_low']],
    ['nothing known of updates or disk', { update: null, freeBytes: null }, []],
  ])('reports %s', (_case, change, expected) => {
    expect(hubWarnings({ ...well, ...change })).toEqual(expected);
  });
});
