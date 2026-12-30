import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { connectDatabase, UnsafeRoleError } from './database.ts';
import { startLocalDatabase } from './embedded.ts';
import { patients } from './schema/index.ts';
import { freePort } from './testing.ts';
import { DEMO_CLINIC_ID, seedDemoClinic } from './seed/demo.ts';

const dataDir = await mkdtemp(join(tmpdir(), 'clinickel-db-'));
afterAll(() => rm(dataDir, { recursive: true, force: true }));

const onError = () => {};

describe('embedded Postgres', () => {
  it('keeps data across restarts and isolates the application user', async () => {
    const port = await freePort();
    const first = await startLocalDatabase({ dataDir, port });
    let count: number;
    try {
      const database = await connectDatabase(first.url, { onError });
      await seedDemoClinic(database);
      count = await database.withTenant(
        DEMO_CLINIC_ID,
        async (tx) => (await tx.select().from(patients)).length,
      );
      await database.close();
      await expect(connectDatabase(first.adminUrl, { onError })).rejects.toThrow(UnsafeRoleError);
    } finally {
      await first.stop();
    }

    const second = await startLocalDatabase({ dataDir, port });
    // As after a crash: the database is still running when the server starts again.
    const reused = await startLocalDatabase({ dataDir, port: await freePort() });
    try {
      expect(reused.url).toBe(second.url);
      const database = await connectDatabase(reused.url, { onError });
      expect(await seedDemoClinic(database)).toEqual([]);
      await database.withTenant(DEMO_CLINIC_ID, async (tx) => {
        expect(await tx.select().from(patients)).toHaveLength(count);
      });
      await database.close();
    } finally {
      await second.stop();
    }
  }, 90_000);
});
