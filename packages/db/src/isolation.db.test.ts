import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { membershipsForPhone } from './access.ts';
import { memberships, otpChallenges, patients, users } from './schema/index.ts';
import { demoPhone } from './seed/demo-data.ts';
import { DEMO_CLINIC_ID, seedDemoClinic } from './seed/demo.ts';
import { createTestDatabase, type TestDatabase } from './testing.ts';

const DEMO_STAFF_PHONES = [demoPhone(100)] as const;
const OTHER_CLINIC_ID = '019b76da-a800-7000-8000-000000000002';

/**
 * Tables deliberately shared by all clinics. Holds no clinic or patient data.
 * `users` and `otp_challenges` have policies of their own, tested below.
 */
const SHARED_TABLES = ['users', 'otp_challenges'];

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
                 -- Read only, for signing in; tested below.
                 and not (p.policyname in ('own_memberships', 'own_clinics') and p.cmd = 'SELECT')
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

describe('signed prescriptions', () => {
  it('cannot be changed or removed by the application', async () => {
    const write = (statement: ReturnType<typeof sql>) =>
      test.database.withTenant(DEMO_CLINIC_ID, (tx) => tx.execute(statement));
    await rejectsWith(write(sql`update signed_prescriptions set advice = 'x'`), DENIED);
    await rejectsWith(write(sql`delete from signed_prescriptions`), DENIED);
  });
});

describe('vital readings', () => {
  it('cannot be changed or removed by the application', async () => {
    const write = (statement: ReturnType<typeof sql>) =>
      test.database.withTenant(DEMO_CLINIC_ID, (tx) => tx.execute(statement));
    await rejectsWith(write(sql`update vital_readings set pulse = 70`), DENIED);
    await rejectsWith(write(sql`delete from vital_readings`), DENIED);
  });
});

describe('handwriting', () => {
  it('cannot be changed or removed by the application', async () => {
    const write = (statement: ReturnType<typeof sql>) =>
      test.database.withTenant(DEMO_CLINIC_ID, (tx) => tx.execute(statement));
    await rejectsWith(write(sql`update ink_entries set erased = '[]'`), DENIED);
    await rejectsWith(write(sql`delete from ink_entries`), DENIED);
  });
});

describe('photos of paper', () => {
  it('cannot be changed or removed by the application', async () => {
    const write = (statement: ReturnType<typeof sql>) =>
      test.database.withTenant(DEMO_CLINIC_ID, (tx) => tx.execute(statement));
    await rejectsWith(write(sql`update paper_pages set image = ''`), DENIED);
    await rejectsWith(write(sql`delete from paper_pages`), DENIED);
    await rejectsWith(write(sql`update paper_reading_requests set page_id = id`), DENIED);
    await rejectsWith(write(sql`delete from paper_readings`), DENIED);
  });
});

describe('certificates and their cancellations', () => {
  it('cannot be changed or removed by the application', async () => {
    const write = (statement: ReturnType<typeof sql>) =>
      test.database.withTenant(DEMO_CLINIC_ID, (tx) => tx.execute(statement));
    await rejectsWith(write(sql`update certificates set code = 'x'`), DENIED);
    await rejectsWith(write(sql`delete from certificates`), DENIED);
    await rejectsWith(write(sql`update certificate_cancellations set reason = 'x'`), DENIED);
    await rejectsWith(write(sql`delete from certificate_cancellations`), DENIED);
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

describe('signing in, before there is a clinic', () => {
  const [owner] = DEMO_STAFF_PHONES;

  it('sees only the number being signed in, and only that person’s memberships', async () => {
    const found = await test.database.withPhone(owner, (tx) => membershipsForPhone(tx, owner));
    expect(found).toMatchObject([{ clinicId: DEMO_CLINIC_ID, fullName: 'Dr. Meera Kulkarni' }]);

    const seen = await test.database.withPhone(owner, async (tx) => ({
      users: (await tx.select().from(users)).length,
      patients: (await tx.select().from(patients)).length,
      staff: (await tx.select().from(memberships)).length,
    }));
    // Without the lookup, which names the user, no membership is visible either.
    expect(seen).toEqual({ users: 1, patients: 0, staff: 0 });
  });

  it('cannot read or write another number’s codes', async () => {
    const row = (phone: string) => ({
      phone,
      codeHash: 'x',
      createdAt: new Date(),
      expiresAt: new Date(),
    });
    await test.database.withPhone(owner, (tx) => tx.insert(otpChallenges).values(row(owner)));
    const others = await test.database.withPhone('+915550009999', (tx) =>
      tx.select().from(otpChallenges),
    );
    expect(others).toEqual([]);
    await rejectsWith(
      test.database.withPhone('+915550009999', (tx) => tx.insert(otpChallenges).values(row(owner))),
      DENIED,
    );
    expect(await test.countAsApplication('otp_challenges')).toBe(0);
  });
});
