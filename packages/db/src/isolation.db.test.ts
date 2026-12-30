import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { patients, users } from './schema/index.ts';
import { DEMO_CLINIC_ID, seedDemoClinic } from './seed/demo.ts';
import { createTestDatabase, type TestDatabase } from './testing.ts';

const OTHER_CLINIC_ID = '019b76da-a800-7000-8000-000000000002';

/**
 * Tables deliberately shared by all clinics. Holds no clinic or patient data.
 * `users` has a policy of its own, tested below.
 */
const SHARED_TABLES = ['users'];

let test: TestDatabase;

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
}, 60_000);
afterAll(() => test.database.close());

const countPatients = (clinicId: string) =>
  test.database.withTenant(clinicId, async (tx) => (await tx.select().from(patients)).length);

const newPatient = (clinicId: string) => ({
  clinicId,
  fullName: 'Test Person',
  phone: '+915550009999',
  sex: 'female' as const,
});

/** Drizzle wraps the Postgres error; its code is on the cause. */
const rejectsWith = (work: Promise<unknown>, code: string) =>
  expect(work).rejects.toMatchObject({ cause: { code } });
const DENIED = '42501';

describe('every table', () => {
  it('forces row-level security with only the tenant policy', async () => {
    const tables = await test.asOwner<{
      name: string;
      forced: boolean;
      policies: string[];
    }>(`
      select c.relname as name,
             c.relrowsecurity and c.relforcerowsecurity as forced,
             array(
               select p.policyname || ':' || (p.qual like '%current_clinic_id()%')
                      || ':' || (p.with_check like '%current_clinic_id()%')
               from pg_policies p
               where p.schemaname = n.nspname and p.tablename = c.relname
             ) as policies
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r', 'p')
        and n.nspname not in ('pg_catalog', 'information_schema', 'drizzle')
        -- Job data holds IDs only (jobs.ts).
        and n.nspname <> 'pgboss'
    `);
    expect(tables.length).toBeGreaterThanOrEqual(5);
    const unprotected = tables.filter(
      (table) =>
        !SHARED_TABLES.includes(table.name) &&
        !(table.forced && table.policies.join() === 'tenant_isolation:true:true'),
    );
    expect(unprotected.map((table) => table.name)).toEqual([]);
  });

  // Foreign keys are checked without row-level security, so they must carry the clinic.
  it('links clinic-owned tables only within one clinic', async () => {
    const loose = await test.asOwner(`
      select conname from pg_constraint c
      where contype = 'f'
        and confrelid not in ('public.clinics'::regclass, 'public.users'::regclass)
        and connamespace <> 'pgboss'::regnamespace
        and not exists (
          select 1 from pg_attribute a
          where a.attrelid = c.conrelid and a.attnum = any(c.conkey) and a.attname = 'clinic_id'
        )
    `);
    expect(loose).toEqual([]);
  });

  it('has no view, which would skip row-level security', async () => {
    const views = await test.asOwner(`
      select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('v', 'm') and n.nspname in ('public', 'app')
        and not coalesce(c.reloptions::text like '%security_invoker=true%', false)
    `);
    expect(views).toEqual([]);
  });
});

describe('tenant isolation', () => {
  it('shows a clinic its own rows and no one else’s', async () => {
    expect(await countPatients(DEMO_CLINIC_ID)).toBeGreaterThan(25);
    expect(await countPatients(OTHER_CLINIC_ID)).toBe(0);
  });

  it('shows nothing when no clinic is set, also after a tenant transaction', async () => {
    await countPatients(DEMO_CLINIC_ID);
    const [setting] = await test.asOwner<{ value: string | null }>(
      `select current_setting('app.clinic_id', true) as value`,
    );
    expect(setting?.value || null).toBeNull();
    // Restricted role again, with nothing set.
    expect(await test.countAsApplication('patients')).toBe(0);
  });

  it('refuses to write into another clinic', async () => {
    await rejectsWith(
      test.database.withTenant(OTHER_CLINIC_ID, (tx) =>
        tx.insert(patients).values(newPatient(DEMO_CLINIC_ID)),
      ),
      DENIED,
    );
  });

  it('cannot change or delete another clinic’s rows', async () => {
    const before = await countPatients(DEMO_CLINIC_ID);
    await test.database.withTenant(OTHER_CLINIC_ID, async (tx) => {
      await tx.update(patients).set({ fullName: 'Changed' });
      await tx.delete(patients);
    });
    expect(await countPatients(DEMO_CLINIC_ID)).toBe(before);
    const changed = await test.asOwner(`select 1 from patients where full_name = 'Changed'`);
    expect(changed).toEqual([]);
  });

  it('cannot switch off its own protection', async () => {
    await rejectsWith(
      test.database.withTenant(DEMO_CLINIC_ID, (tx) =>
        tx.execute(sql`alter table patients disable row level security`),
      ),
      DENIED,
    );
  });
});

describe('users, shared by all clinics', () => {
  const userCount = (clinicId: string) =>
    test.database.withTenant(clinicId, async (tx) => (await tx.select().from(users)).length);

  it('shows a clinic only its own staff’s numbers', async () => {
    expect(await userCount(DEMO_CLINIC_ID)).toBeGreaterThan(5);
    expect(await userCount(OTHER_CLINIC_ID)).toBe(0);
    expect(await test.countAsApplication('users')).toBe(0);
  });

  it('cannot be written by the application', async () => {
    const write = (statement: ReturnType<typeof sql>) =>
      test.database.withTenant(DEMO_CLINIC_ID, (tx) => tx.execute(statement));
    await rejectsWith(write(sql`insert into users (phone) values ('+915550008888')`), DENIED);
    await rejectsWith(write(sql`update users set phone = '+915550008888'`), DENIED);
    await rejectsWith(write(sql`delete from users`), DENIED);
  });
});
