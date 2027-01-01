/** What the hub knows about the computer it runs on, for the owner's screen. */
import { X509Certificate } from 'node:crypto';
import { readFile, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import type { HubHealth } from '@clinickel/contracts';
import { z } from 'zod';
import type { LocalTls } from './access.ts';
import { addressesForDevices } from './network.ts';

export interface HubMachine {
  dataDir: string;
  /** The plain HTTP port, where a device that does not yet trust the hub begins. */
  httpPort: number;
  tls: LocalTls | undefined;
  backup: { secondPlace: boolean } | undefined;
  /** The updater's record of releases. Absent when the hub was not installed with one. */
  statePath: string | undefined;
  syncs: boolean;
}

const backupStatus = z.object({ lastBackupAt: z.iso.datetime(), copied: z.boolean() });
const updateState = z.object({
  current: z.string(),
  staged: z.string().optional(),
  bad: z.array(z.string()).default([]),
});

/** Undefined when the file is missing or damaged: the screen then claims nothing from it. */
async function readJson<T>(path: string, schema: z.ZodType<T>): Promise<T | undefined> {
  try {
    return schema.parse(JSON.parse(await readFile(path, 'utf8')));
  } catch {
    return undefined;
  }
}

const newer = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true }) > 0;

/**
 * The addresses to start a new device on. Numbers first, as Android often cannot look up a
 * `.local` name; a self-assigned number (169.254) last, as it rarely works.
 */
export function pairingAddresses(names: ReturnType<LocalTls['names']>, port: number): string[] {
  const rank = (name: string) =>
    name.startsWith('169.254.') ? 2 : name.endsWith('.local') ? 1 : 0;
  return addressesForDevices(names)
    .sort((a, b) => rank(a) - rank(b))
    .map((name) => `http://${name}:${port}/#/connect`);
}

export async function describeMachine(
  machine: HubMachine,
  version: string,
): Promise<{
  version: string;
  machine: Omit<NonNullable<HubHealth['machine']>, 'sync'>;
}> {
  const { tls, backup, statePath } = machine;
  const status = await readJson(join(machine.dataDir, 'backups', 'status.json'), backupStatus);
  const state = statePath ? await readJson(statePath, updateState) : undefined;
  const disk = await statfs(machine.dataDir).catch(() => undefined);
  return {
    version: state?.current ?? version,
    machine: {
      pairing: tls
        ? {
            addresses: pairingAddresses(tls.names(), machine.httpPort),
            fingerprint: new X509Certificate(tls.authorityCertificate).fingerprint256,
          }
        : null,
      backup: {
        on: backup !== undefined,
        secondPlace: backup?.secondPlace ?? false,
        last: status ? { at: status.lastBackupAt, copied: status.copied } : null,
      },
      update: state
        ? {
            staged: state.staged ?? null,
            failed: state.bad.filter((bad) => newer(bad, state.current)).at(-1) ?? null,
          }
        : null,
      freeBytes: disk ? disk.bavail * disk.bsize : null,
    },
  };
}
