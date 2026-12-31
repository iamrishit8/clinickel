/** Data saved by a released version survives the migrations that follow it. */
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, expect, it } from 'vitest';
import { MIGRATIONS_DIR } from './migrate.ts';

const client = new PGlite();
let earlier: string | undefined;

afterAll(async () => {
  await client.close();
  if (earlier) await rm(earlier, { recursive: true });
});

it('turns staff members into users and memberships, keeping their IDs', async () => {
  earlier = await mkdtemp(join(tmpdir(), 'clinickel-migrations-'));
  await cp(MIGRATIONS_DIR, earlier, { recursive: true });
  const journalFile = join(earlier, 'meta', '_journal.json');
  const journal = JSON.parse(await readFile(journalFile, 'utf8')) as { entries: unknown[] };
  // Up to and including 0004, the last before staff became memberships.
  await writeFile(
    journalFile,
    JSON.stringify({ ...journal, entries: journal.entries.slice(0, 5) }),
  );
  const db = drizzle(client);
  await migrate(db, { migrationsFolder: earlier });

  const clinic = '019b76da-a800-7000-8000-000000000001';
  const staff = '019b76da-a800-7000-8000-000000000002';
  await client.exec(`
    insert into clinics (id, name) values ('${clinic}', 'Old');
    insert into staff_members (id, clinic_id, full_name, phone, role, registration_number, active)
    values ('${staff}', '${clinic}', 'Dr. Old', '+915550000001', 'doctor', 'DEMO-1', false);
  `);
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });

  const { rows } = await client.query(`
    select m.id, m.clinic_id, m.full_name, m.roles, m.active, m.all_branches, u.phone
    from memberships m join users u on u.id = m.user_id
  `);
  expect(rows).toEqual([
    {
      id: staff,
      clinic_id: clinic,
      full_name: 'Dr. Old',
      roles: ['doctor'],
      active: false,
      all_branches: true,
      phone: '+915550000001',
    },
  ]);

  // What was there before there was a change log is in it, so that it syncs.
  const logged = await client.query(
    `select table_name, seq::int as seq, local from sync_changes order by seq`,
  );
  expect(logged.rows).toEqual([
    { table_name: 'clinics', seq: 1, local: true },
    { table_name: 'memberships', seq: 2, local: true },
  ]);
});
