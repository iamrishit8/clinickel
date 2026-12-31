/**
 * Rebuilds a hub's data directory from a backup: a new database with the backed-up rows, and the
 * certificates. The new database has its own server ID, as the audit log requires. Built beside
 * its final place and moved in only when complete; data already there is set aside, not deleted.
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import {
  canRestore,
  loadSnapshot,
  requeuePendingEvents,
  startLocalDatabase,
  type SnapshotRecord,
} from '@clinickel/db';
import type { BackupRecord } from './backup.ts';
import { BackupError, readBackupFile } from './file.ts';

export interface RestoreResult {
  /** The settings the old hub ran with. */
  settings: Record<string, string>;
  /** Where the data that was there before now is. */
  setAside: string | undefined;
}

/** Reads a backup to its end, which proves that the code opens it and nothing is damaged. */
export async function verifyBackup(file: string, key: Buffer): Promise<void> {
  const records = readBackupFile(file, key);
  while (!(await records.next()).done);
}

/** Only the certificates: a backup must not be able to write anywhere else. */
const RESTORABLE = /^tls\/[a-z]+\.(key|crt)$/;

export async function restoreBackup({
  file,
  key,
  dataDir,
  port,
  now = new Date(),
}: {
  file: string;
  key: Buffer;
  /** No server may be using it. */
  dataDir: string;
  /** A free port for the database while it is filled. */
  port: number;
  now?: Date;
}): Promise<RestoreResult> {
  const target = resolve(dataDir);
  const running = await readFile(join(target, 'postgres', 'postmaster.pid'), 'utf8').catch(
    () => undefined,
  );
  if (running !== undefined) throw new BackupError('Stop the hub before restoring');

  // Read through once first: a wrong code or a damaged file is found before anything is built.
  let version = 0;
  const settings: Record<string, string> = {};
  const files: { path: string; content: string }[] = [];
  for await (const record of readBackupFile(file, key) as AsyncIterable<BackupRecord>) {
    if (record.type === 'schema') version = record.version;
    if (record.type === 'settings') Object.assign(settings, record.values);
    if (record.type === 'file' && RESTORABLE.test(record.path)) files.push(record);
  }
  if (!canRestore(version)) {
    throw new BackupError('The backup is from a newer version. Update this hub, then restore.');
  }

  const building = `${target}.restoring`;
  await rm(building, { recursive: true, force: true });
  const local = await startLocalDatabase({ dataDir: building, port, schemaVersion: version });
  try {
    await loadSnapshot(local.adminUrl, rows(file, key));
  } finally {
    await local.stop();
  }
  // Bring an older backup up to date, then give waiting events their jobs.
  const current = await startLocalDatabase({ dataDir: building, port });
  try {
    await requeuePendingEvents(current.adminUrl, current.url);
  } finally {
    await current.stop();
  }
  for (const { path, content } of files) {
    await mkdir(dirname(join(building, path)), { recursive: true, mode: 0o700 });
    await writeFile(join(building, path), content, { mode: 0o600 });
  }

  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const aside = `${target}.before-restore-${stamp}`;
  let setAside: string | undefined = aside;
  try {
    await rename(target, aside);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    setAside = undefined;
  }
  await rename(building, target);
  // The old backups stay where the next restore would look for them.
  if (setAside) await rename(join(setAside, 'backups'), join(target, 'backups')).catch(() => {});
  return { settings, setAside };
}

async function* rows(file: string, key: Buffer): AsyncGenerator<SnapshotRecord> {
  for await (const record of readBackupFile(file, key) as AsyncIterable<BackupRecord>) {
    if (record.type !== 'file' && record.type !== 'settings') yield record;
  }
}
