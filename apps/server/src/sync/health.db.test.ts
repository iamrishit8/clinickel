import { tmpdir } from 'node:os';
import { DEMO_CLINIC_ID, seedDemoClinic, syncStanding } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { query } from '../pipeline/command.ts';
import { readHealth } from './health.ts';

let test: TestDatabase;

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
}, 120_000);
afterAll(() => test.database.close());

const standing = () => test.database.withTenant(DEMO_CLINIC_ID, (tx) => syncStanding(tx));

describe('syncStanding', () => {
  it('counts what has not reached the cloud, and names only staff among what is held', async () => {
    const before = await standing();
    expect(before).toMatchObject({ lastSyncedAt: null, heldCount: 0, held: [] });
    expect(before.unsent).toBeGreaterThan(0);

    await test.database.withTenant(DEMO_CLINIC_ID, async (tx) => {
      for (const [table, name] of [
        ['memberships', 'Sunil Pawar'],
        ['patients', 'Asha Jadhav'],
      ]) {
        const change = JSON.stringify({ data: { fullName: name } });
        await tx.execute(
          sql`insert into sync_held (clinic_id, table_name, row_key, change, error_code)
              values (${DEMO_CLINIC_ID}, ${table}, '{"id":"1"}', ${change}::jsonb, '23505')`,
        );
      }
      await tx.execute(
        sql`insert into sync_state (clinic_id, pushed_seq)
            select clinic_id, max(seq) from sync_changes group by clinic_id`,
      );
    });
    const after = await standing();

    expect(after).toMatchObject({ unsent: 0, heldCount: 2 });
    expect(after.held.map(({ table, name }) => [table, name]).sort()).toEqual([
      ['memberships', 'Sunil Pawar'],
      ['patients', null],
    ]);
  });
});

describe('readHealth', () => {
  const actor = {
    kind: 'staff' as const,
    clinicId: DEMO_CLINIC_ID,
    staffId: '019b76da-a800-7000-8000-000000000001',
    roles: ['owner' as const],
  };
  const read = (machine?: Parameters<typeof readHealth>[0]) =>
    query(test.database, readHealth(machine), { actor, input: {} });

  it('says what the hub computer and the database know, and only the database in the cloud', async () => {
    const hub = await read({
      // No backups and no updater's record are there.
      dataDir: tmpdir(),
      httpPort: 3000,
      tls: undefined,
      backup: undefined,
      statePath: undefined,
      syncs: true,
    });
    expect(hub).toMatchObject({
      server: 'hub',
      held: { count: 2 },
      machine: { backup: { on: false }, sync: { on: true, lastSyncedAt: null, unsent: 0 } },
    });
    expect(await read()).toMatchObject({ server: 'cloud', machine: null, held: { count: 2 } });
  });
});
