/**
 * A hub on a real Postgres: its power cut in the middle of a write, and the computer replaced by
 * another that is restored from a backup.
 */
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@clinickel/core';
import { connectDatabase, findBrokenAuditEntries, startLocalDatabase } from '@clinickel/db';
import { freePort, type TestDatabase } from '@clinickel/db/testing';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeBackup } from '../backup/backup.ts';
import { newRecoveryCode, parseRecoveryCode } from '../backup/key.ts';
import { restoreBackup } from '../backup/restore.ts';
import { createLogger } from '../logger.ts';
import { registerPatient } from '../patients/commands.ts';
import { execute } from '../pipeline/command.ts';
import { syncOnce, type CloudLink } from '../sync/exchange.ts';
import {
  clinicId,
  contents,
  logEntries,
  newPatient,
  owner,
  register,
  startPair,
} from '../sync/testing.ts';

const SLOW = 180_000;

const folders: string[] = [];
async function folder(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'clinickel-faults-'));
  folders.push(dir);
  return dir;
}

type Hub = Pick<TestDatabase, 'database' | 'asOwner'> & {
  adminUrl: string;
  /** Postgres stops at once, writing nothing more, as when the power goes. */
  powerCut(): Promise<void>;
  stop(): Promise<void>;
};

const running = new Set<Hub>();

async function startHub(dataDir: string): Promise<Hub> {
  const local = await startLocalDatabase({ dataDir, port: await freePort() });
  // Connections dropped by a power cut report it here.
  const database = await connectDatabase(local.url, { onError: () => {} });
  const hub: Hub = {
    database,
    adminUrl: local.adminUrl,
    async asOwner<Row>(statement: string, params?: unknown[]) {
      const client = new pg.Client({ connectionString: local.adminUrl });
      await client.connect();
      try {
        // Written the way the cloud's test database writes times, so the two compare.
        await client.query("set timezone = 'UTC'");
        return (await client.query(statement, params)).rows as Row[];
      } finally {
        await client.end();
      }
    },
    async powerCut() {
      const file = await readFile(join(dataDir, 'postgres', 'postmaster.pid'), 'utf8');
      const pid = Number(file.split('\n')[0]);
      process.kill(pid, 'SIGQUIT');
      const alive = () => {
        try {
          return process.kill(pid, 0);
        } catch {
          return false;
        }
      };
      while (alive()) await new Promise((done) => setTimeout(done, 50));
    },
    async stop() {
      running.delete(hub);
      await database.close().catch(() => {});
      await local.stop().catch(() => {});
    },
  };
  running.add(hub);
  return hub;
}

let pair: Awaited<ReturnType<typeof startPair>>;
let dataDir: string;
let hub: Hub;

const sync = (at: Hub, link: CloudLink = pair.link) => syncOnce(at.database, clinicId, link);

const count = async (at: Hub, table: string) =>
  (await at.asOwner<{ n: number }>(`select count(*)::int as n from ${table}`))[0]?.n;

const written = async (at: Hub) => {
  const all: Record<string, number | undefined> = {};
  for (const table of [
    'patients',
    'audit_log',
    'idempotency_keys',
    'outbox_events',
    'sync_changes',
    'pgboss.job',
  ]) {
    all[table] = await count(at, table);
  }
  return all;
};

const named = async (at: Pick<Hub, 'asOwner'>, fullName: string) =>
  (await at.asOwner('select 1 from patients where full_name = $1', [fullName])).length;

beforeAll(async () => {
  pair = await startPair();
  dataDir = await folder();
  hub = await startHub(dataDir);
  await sync(hub);
}, SLOW);

afterAll(async () => {
  for (const left of running) await left.stop();
  await pair.cloud.database.close();
  await pair.hub.database.close();
  for (const dir of folders) await rm(dir, { recursive: true, force: true });
}, SLOW);

describe('power cut at the hub', () => {
  it(
    'in the middle of a write leaves none of it, and the retry saves it once',
    async () => {
      const request = {
        actor: owner,
        idempotencyKey: newId(),
        input: newPatient('Half Written', '+915550007001'),
      };
      const before = await written(hub);
      const interrupted: typeof registerPatient = {
        ...registerPatient,
        async run(context) {
          const outcome = await registerPatient.run(context);
          await hub.powerCut();
          return outcome;
        },
      };
      await expect(execute(hub.database, interrupted, request)).rejects.toThrow();
      await hub.stop();
      hub = await startHub(dataDir);
      expect(await written(hub)).toEqual(before);

      const first = await execute(hub.database, registerPatient, request);
      // Saved, but the answer never reached the device: it asks again after another cut.
      await hub.powerCut();
      await hub.stop();
      hub = await startHub(dataDir);
      expect(await execute(hub.database, registerPatient, request)).toEqual(first);
      expect(await named(hub, 'Half Written')).toBe(1);
      expect(await hub.database.withTenant(clinicId, (tx) => findBrokenAuditEntries(tx))).toEqual(
        [],
      );
    },
    SLOW,
  );

  it('one request sent twice at once, as by two tabs, is saved once', async () => {
    const request = {
      actor: owner,
      idempotencyKey: newId(),
      input: newPatient('Two Tabs', '+915550007002'),
    };
    const [one, two] = await Promise.all([
      execute(hub.database, registerPatient, request),
      execute(hub.database, registerPatient, request),
    ]);
    expect(two).toEqual(one);
    expect(await named(hub, 'Two Tabs')).toBe(1);
  });
});

describe('the hub computer replaced', () => {
  it(
    'carries on from a backup, and gets back from the cloud what had been sent',
    async () => {
      const key = parseRecoveryCode(newRecoveryCode()) as Buffer;
      await register(hub, 'Before Backup', '+915550007101');
      await sync(hub);
      await register(hub, 'Waiting At Backup', '+915550007102');

      const copyDir = await folder();
      // Left by a backup that lost power: the next one clears it away.
      await mkdir(join(dataDir, 'backups'), { recursive: true });
      await writeFile(join(dataDir, 'backups', 'clinickel-cut.backup.partial'), 'half');
      const status = await makeBackup(
        { dataDir, adminUrl: hub.adminUrl, key, copyDir, settings: {} },
        createLogger('error', () => {}),
      );
      expect((await readdir(join(dataDir, 'backups'))).join()).not.toContain('.partial');

      // After the backup: some reaches the cloud, some is still only on the old computer.
      await sync(hub);
      const sentLater = {
        actor: owner,
        idempotencyKey: newId(),
        input: newPatient('Sent After Backup', '+915550007103'),
      };
      await execute(hub.database, registerPatient, sentLater);
      await register(pair.cloud, 'Made In Cloud', '+915550007104');
      await sync(hub);
      await register(hub, 'Never Sent', '+915550007105');
      await hub.powerCut();
      await hub.stop();

      const replacement = join(await folder(), 'data');
      await restoreBackup({
        file: join(copyDir, status.file),
        key,
        dataDir: replacement,
        port: await freePort(),
      });
      hub = await startHub(replacement);
      await register(hub, 'On The New Computer', '+915550007106');
      expect((await sync(hub)).held).toBe(0);
      expect((await sync(hub)).held).toBe(0);

      expect(await contents(hub)).toEqual(await contents(pair.cloud));
      expect(await logEntries(hub)).toEqual(await logEntries(pair.cloud));
      for (const name of [
        'Before Backup',
        'Waiting At Backup',
        'Sent After Backup',
        'Made In Cloud',
        'On The New Computer',
      ]) {
        expect([name, await named(hub, name)]).toEqual([name, 1]);
      }
      // Lost with the old computer, as the runbook says.
      expect(await named(hub, 'Never Sent')).toBe(0);
      expect(await hub.database.withTenant(clinicId, (tx) => findBrokenAuditEntries(tx))).toEqual(
        [],
      );

      // A device that never heard the old hub's answer is questioned, not obeyed twice.
      await expect(execute(hub.database, registerPatient, sentLater)).rejects.toMatchObject({
        code: 'conflict',
      });
    },
    SLOW,
  );
});
