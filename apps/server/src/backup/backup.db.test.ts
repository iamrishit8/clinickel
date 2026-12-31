import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  connectDatabase,
  DEMO_CLINIC_ID,
  findBrokenAuditEntries,
  seedDemoClinic,
  startLocalDatabase,
} from '@clinickel/db';
import { freePort } from '@clinickel/db/testing';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { createLogger } from '../logger.ts';
import { backupDue, makeBackup } from './backup.ts';
import { newRecoveryCode, parseRecoveryCode } from './key.ts';
import { restoreBackup, verifyBackup } from './restore.ts';

const SLOW = 120_000;
const logger = createLogger('error');

const made: string[] = [];
async function folder(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'clinickel-backup-'));
  made.push(dir);
  return dir;
}
afterAll(async () => {
  for (const dir of made) await rm(dir, { recursive: true, force: true });
});

const key = parseRecoveryCode(newRecoveryCode()) as Buffer;

async function query(url: string, statement: string): Promise<Record<string, unknown>[]> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query(statement)).rows;
  } finally {
    await client.end();
  }
}

/** Every row of every table, as text. */
async function contents(url: string): Promise<Record<string, string[]>> {
  const tables = await query(
    url,
    "select tablename as name from pg_tables where schemaname = 'public' order by 1",
  );
  const all: Record<string, string[]> = {};
  for (const { name } of tables) {
    const rows = await query(url, `select t::text as row from "${String(name)}" t order by 1`);
    all[String(name)] = rows.map((r) => String(r.row));
  }
  return all;
}

const serverId = async (url: string) => (await query(url, 'select app.server_id() as id'))[0]?.id;

async function restored<T>(dataDir: string, work: (adminUrl: string, url: string) => Promise<T>) {
  const local = await startLocalDatabase({ dataDir, port: await freePort() });
  try {
    return await work(local.adminUrl, local.url);
  } finally {
    await local.stop();
  }
}

describe('a hub backup', () => {
  it(
    'brings back every row, the certificates and the settings under a new server ID',
    async () => {
      const [dataDir, copyDir] = [await folder(), await folder()];
      await mkdir(join(dataDir, 'tls'));
      await writeFile(join(dataDir, 'tls', 'authority.key'), 'the authority key');

      const local = await startLocalDatabase({ dataDir, port: await freePort() });
      let original: Record<string, string[]>;
      let originalId: unknown;
      let file: string;
      try {
        const database = await connectDatabase(local.url, { onError: () => {} });
        await seedDemoClinic(database);
        // Text that the row format has to quote, and Indian scripts.
        await database.close();
        await query(
          local.adminUrl,
          `update patients set full_name = E'आशा "A", (b)\\\\c\\nd' where id =
             (select id from patients order by id limit 1)`,
        );
        original = await contents(local.adminUrl);
        originalId = await serverId(local.adminUrl);

        const status = await makeBackup(
          {
            dataDir,
            adminUrl: local.adminUrl,
            key,
            copyDir,
            settings: { CLINICKEL_SYNC_KEY: 'kept' },
          },
          logger,
        );
        expect(status.copied).toBe(true);
        file = join(copyDir, status.file);
      } finally {
        await local.stop();
      }
      expect(original.patients?.length).toBeGreaterThan(0);
      expect(original.audit_log).toBeDefined();
      expect((await readFile(file)).includes('authority key')).toBe(false);
      expect(await backupDue(dataDir)).toBe(false);

      // A replacement computer: nothing there yet.
      const replacement = join(await folder(), 'data');
      const result = await restoreBackup({
        file,
        key,
        dataDir: replacement,
        port: await freePort(),
      });
      expect(result).toEqual({ settings: { CLINICKEL_SYNC_KEY: 'kept' }, setAside: undefined });
      expect(await readFile(join(replacement, 'tls', 'authority.key'), 'utf8')).toBe(
        'the authority key',
      );
      await restored(replacement, async (adminUrl, url) => {
        expect(await contents(adminUrl)).toEqual({ ...original, sessions: [] });
        expect(await serverId(adminUrl)).not.toBe(originalId);
        const database = await connectDatabase(url, { onError: () => {} });
        try {
          const broken = await database.withTenant(DEMO_CLINIC_ID, (tx) =>
            findBrokenAuditEntries(tx),
          );
          expect(broken).toEqual([]);
        } finally {
          await database.close();
        }
      });
    },
    SLOW,
  );

  it(
    'restores one made by an older version and brings it up to date',
    async () => {
      const dataDir = await folder();
      const clinic = '01890000-0000-7000-8000-000000000001';
      const local = await startLocalDatabase({
        dataDir,
        port: await freePort(),
        schemaVersion: 11,
      });
      let file: string;
      try {
        await query(
          local.adminUrl,
          `insert into clinics (id, name) values ('${clinic}', 'Old clinic')`,
        );
        const status = await makeBackup(
          { dataDir, adminUrl: local.adminUrl, key, copyDir: undefined, settings: {} },
          logger,
        );
        file = join(dataDir, 'backups', status.file);
      } finally {
        await local.stop();
      }

      const result = await restoreBackup({ file, key, dataDir, port: await freePort() });
      // What was there is set aside, and the backups stay with the hub.
      expect(await readdir(result.setAside ?? '')).toContain('postgres');
      expect(await readdir(join(dataDir, 'backups'))).toContain('status.json');
      await restored(dataDir, async (adminUrl) => {
        expect(await query(adminUrl, 'select name from clinics')).toEqual([{ name: 'Old clinic' }]);
      });
    },
    SLOW,
  );

  it(
    'changes nothing when the code is wrong or the file is damaged',
    async () => {
      const dataDir = await folder();
      const local = await startLocalDatabase({ dataDir, port: await freePort() });
      let file: string;
      try {
        const status = await makeBackup(
          {
            dataDir,
            adminUrl: local.adminUrl,
            key,
            copyDir: join(dataDir, 'unplugged'),
            settings: {},
          },
          logger,
        );
        // The second place was not there; the backup itself was still made.
        expect(status.copied).toBe(false);
        file = join(dataDir, 'backups', status.file);
      } finally {
        await local.stop();
      }
      const before = await readdir(dataDir);
      const wrong = parseRecoveryCode(newRecoveryCode()) as Buffer;
      const port = await freePort();
      await expect(restoreBackup({ file, key: wrong, dataDir, port })).rejects.toThrow('wrong');

      const bytes = await readFile(file);
      const damaged = join(dataDir, '..', `${Date.now()}.backup`);
      made.push(damaged);
      for (const broken of [bytes.subarray(0, -1), flipped(bytes, bytes.length - 20)]) {
        await writeFile(damaged, broken);
        await expect(verifyBackup(damaged, key)).rejects.toThrow('damaged');
      }
      await expect(verifyBackup(file, key)).resolves.toBeUndefined();
      expect(await readdir(dataDir)).toEqual(before);
    },
    SLOW,
  );
});

function flipped(bytes: Buffer, at: number): Buffer {
  const copy = Buffer.from(bytes);
  copy[at] = (copy[at] ?? 0) ^ 1;
  return copy;
}
