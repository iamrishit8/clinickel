/**
 * What goes into a hub's backup, and when one is made: the database, the certificates that
 * devices trust, and the settings a replacement computer needs. Needs no internet.
 */
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readSnapshot, type SnapshotRecord } from '@clinickel/db';
import type { Logger } from '../logger.ts';
import { describeError } from '../redact.ts';
import { writeBackupFile } from './file.ts';

export type BackupRecord =
  | SnapshotRecord
  | { type: 'file'; path: string; content: string }
  | { type: 'settings'; values: Record<string, string> };

const NAME = /^clinickel-\d{8}T\d{6}Z\.backup$/;
const KEEP = 14;
const EVERY_MS = 24 * 60 * 60 * 1000;
const CHECK_EVERY_MS = 60 * 60 * 1000;
/** Lets a starting server settle first. */
const FIRST_MS = 10 * 1000;

export interface BackupOptions {
  dataDir: string;
  adminUrl: string;
  key: Buffer;
  copyDir: string | undefined;
  settings: Record<string, string>;
}

export interface BackupStatus {
  lastBackupAt: string;
  file: string;
  /** False when a second place is set and the copy did not get there. */
  copied: boolean;
}

/** Oldest first. The name holds the time, so the names sort. */
async function backupsIn(dir: string): Promise<string[]> {
  const found = await readdir(dir).catch(() => []);
  return found.filter((name) => NAME.test(name)).sort();
}

async function prune(dir: string): Promise<void> {
  const old = (await backupsIn(dir)).slice(0, -KEEP);
  for (const name of old) await rm(join(dir, name), { force: true });
}

async function certificates(dataDir: string): Promise<BackupRecord[]> {
  const dir = join(dataDir, 'tls');
  const names = (await readdir(dir).catch(() => [])).filter((n) => /\.(key|crt)$/.test(n));
  return Promise.all(
    names.map(async (name) => ({
      type: 'file' as const,
      path: `tls/${name}`,
      content: await readFile(join(dir, name), 'utf8'),
    })),
  );
}

export async function makeBackup(
  options: BackupOptions,
  logger: Logger,
  now = new Date(),
): Promise<BackupStatus> {
  const dir = join(options.dataDir, 'backups');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  // Left by a power cut.
  for (const left of await readdir(dir)) {
    if (left.endsWith('.partial')) await rm(join(dir, left), { force: true });
  }
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const name = `clinickel-${stamp}.backup`;
  const path = join(dir, name);
  await writeBackupFile(path, options.key, async (write) => {
    await write({ type: 'settings', values: options.settings } satisfies BackupRecord);
    for (const file of await certificates(options.dataDir)) await write(file);
    await readSnapshot(options.adminUrl, write);
  });
  await prune(dir);

  let copied = true;
  if (options.copyDir) {
    const target = join(options.copyDir, name);
    try {
      // Never created: an unplugged drive must not turn into a folder on this disk.
      await stat(options.copyDir);
      await copyFile(path, `${target}.partial`);
      await rename(`${target}.partial`, target);
      await prune(options.copyDir);
    } catch (error) {
      copied = false;
      logger.warn('backup not copied to the second place', describeError(error));
    }
  }
  const status: BackupStatus = { lastBackupAt: now.toISOString(), file: name, copied };
  await writeFile(join(dir, 'status.json'), JSON.stringify(status), { mode: 0o600 });
  logger.info('backup made', { copied });
  return status;
}

/** True when the newest backup is a day old, or there is none. */
export async function backupDue(dataDir: string, now = new Date()): Promise<boolean> {
  const newest = (await backupsIn(join(dataDir, 'backups'))).at(-1);
  if (!newest) return true;
  const iso = newest.replace(
    /^clinickel-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z\.backup$/,
    '$1-$2-$3T$4:$5:$6Z',
  );
  const age = now.getTime() - new Date(iso).getTime();
  // A time in the future means the clock was wrong: make a fresh one.
  return age >= EVERY_MS || age < -CHECK_EVERY_MS;
}

export function startBackups(options: BackupOptions, logger: Logger): { stop(): Promise<void> } {
  let timer: NodeJS.Timeout | undefined;
  let running = Promise.resolve();
  let stopped = false;
  const check = async () => {
    try {
      if (await backupDue(options.dataDir)) await makeBackup(options, logger);
    } catch (error) {
      logger.error('backup failed', describeError(error));
    }
  };
  const schedule = (after: number) => {
    timer = setTimeout(() => {
      running = check().then(() => {
        if (!stopped) schedule(CHECK_EVERY_MS);
      });
    }, after);
    timer.unref();
  };
  schedule(FIRST_MS);
  return {
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      return running;
    },
  };
}
