import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeMachine, pairingAddresses, type HubMachine } from './machine.ts';

let dataDir: string;
let machine: HubMachine;

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'clinickel-machine-'));
  machine = {
    dataDir,
    httpPort: 3000,
    tls: undefined,
    backup: { secondPlace: true },
    statePath: join(dataDir, 'state.json'),
    syncs: false,
  };
});
afterAll(() => rm(dataDir, { recursive: true, force: true }));

describe('pairingAddresses', () => {
  it('offers numbers first, then the name, then a self-assigned number', () => {
    const names = {
      dnsNames: ['reception.local', 'localhost'],
      ips: ['169.254.3.4', '192.168.1.20', '127.0.0.1'],
    };
    expect(pairingAddresses(names, 3000)).toEqual([
      'http://192.168.1.20:3000/#/connect',
      'http://reception.local:3000/#/connect',
      'http://169.254.3.4:3000/#/connect',
    ]);
  });
});

describe('describeMachine', () => {
  it('claims nothing from files that are missing or damaged', async () => {
    const before = await describeMachine(machine, '1.0.0');
    await mkdir(join(dataDir, 'backups'), { recursive: true });
    await writeFile(join(dataDir, 'backups', 'status.json'), '{"lastBackupAt":');
    const damaged = await describeMachine(machine, '1.0.0');

    for (const found of [before, damaged]) {
      expect(found.version).toBe('1.0.0');
      expect(found.machine).toMatchObject({
        pairing: null,
        backup: { on: true, secondPlace: true, last: null },
        update: null,
      });
      expect(found.machine.freeBytes).toBeGreaterThan(0);
    }
  });

  it('reads the last backup and the updater’s record', async () => {
    await mkdir(join(dataDir, 'backups'), { recursive: true });
    await writeFile(
      join(dataDir, 'backups', 'status.json'),
      JSON.stringify({ lastBackupAt: '2026-05-10T02:00:00.000Z', file: 'x', copied: false }),
    );
    await writeFile(
      join(dataDir, 'state.json'),
      // 1.9.0 failed long ago and has been passed; 1.11.0 has not.
      JSON.stringify({ current: '1.10.0', bad: ['1.9.0', '1.11.0'] }),
    );
    const found = await describeMachine(machine, '0.0.0');

    expect(found.version).toBe('1.10.0');
    expect(found.machine.backup.last).toEqual({ at: '2026-05-10T02:00:00.000Z', copied: false });
    expect(found.machine.update).toEqual({ staged: null, failed: '1.11.0' });
  });
});
