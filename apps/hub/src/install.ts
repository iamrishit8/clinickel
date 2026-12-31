/**
 * Installs a hub from an unpacked release. Run again, it upgrades the installation and keeps the
 * data, the settings and the recovery code. This is also how the supervisor itself is replaced.
 */
import { chmod, copyFile, cp, mkdir, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { newRecoveryCode } from '@clinickel/server';
import {
  layout,
  readSettings,
  readState,
  VERSION_PATTERN,
  writeSettings,
  writeState,
  type HubState,
  type Settings,
} from './layout.ts';
import { runtimeOf } from './server-process.ts';
import { holder } from './supervisor.ts';

export class InstallError extends Error {
  override readonly name = 'InstallError';
}

export interface InstallResult {
  version: string;
  /** Set only when one was made now. It is shown once and must be written down. */
  recoveryCode: string | undefined;
}

export async function installHub({
  from,
  root,
  settings = {},
}: {
  /** The unpacked release. */
  from: string;
  root: string;
  /** Added to the settings already there. */
  settings?: Settings;
}): Promise<InstallResult> {
  const at = layout(root);
  const { version } = JSON.parse(await readFile(join(from, 'release.json'), 'utf8')) as {
    version: string;
  };
  if (!VERSION_PATTERN.test(version)) throw new InstallError('Not a release');
  if (await holder(at.lock)) throw new InstallError('Stop the hub before installing');

  await mkdir(at.releases, { recursive: true });
  // The database, the keys and the settings live here.
  await chmod(at.root, 0o700);
  const partial = `${at.release(version)}.partial`;
  await rm(partial, { recursive: true, force: true });
  await cp(from, partial, { recursive: true, verbatimSymlinks: true });
  await rm(at.release(version), { recursive: true, force: true });
  await rename(partial, at.release(version));

  const node = join(root, process.platform === 'win32' ? 'node.exe' : 'node');
  await rm(node, { force: true });
  await copyFile(runtimeOf(at.release(version)), node);
  await chmod(node, 0o755);
  await copyFile(join(from, 'hub', 'supervisor.mjs'), at.supervisor);

  const before = await readSettings(at);
  const merged = { ...before, ...settings };
  const recoveryCode = merged.CLINICKEL_BACKUP_KEY ? undefined : newRecoveryCode();
  if (recoveryCode) merged.CLINICKEL_BACKUP_KEY = recoveryCode;
  await writeSettings(at, merged);

  const old = await readState(at).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (old?.trial) throw new InstallError('An update was interrupted. Start the hub once first.');
  const state: HubState = {
    current: version,
    previous: old && old.current !== version ? old.current : old?.previous,
    staged: undefined,
    trial: undefined,
    bad: (old?.bad ?? []).filter((bad) => bad !== version),
  };
  await writeState(at, state);
  return { version, recoveryCode };
}
