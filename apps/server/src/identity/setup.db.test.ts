import type { ClinicSetup } from '@clinickel/contracts';
import { newId, type Actor } from '@clinickel/core';
import { DEMO_CLINIC_ID, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execute, query, type Command, type Json } from '../pipeline/command.ts';
import type { z } from 'zod';
import { createClinic } from './commands.ts';
import { readSetup, setDoctorProfile, setLetterhead, setOpeningHours } from './setup.ts';

let test: TestDatabase;
const other = newId();
let branchId = '';
let doctorId = '';

const owner = (clinicId: string): Actor => ({
  kind: 'staff',
  clinicId,
  staffId: newId(),
  roles: ['owner'],
});

const run = <Schema extends z.ZodType, Result extends Json>(
  command: Command<Schema, Result>,
  input: unknown,
  actor: Actor = owner(DEMO_CLINIC_ID),
) => execute(test.database, command, { actor, input, idempotencyKey: newId(), requestId: newId() });

const read = async (actor: Actor = owner(DEMO_CLINIC_ID)): Promise<ClinicSetup> =>
  query(test.database, readSetup, { actor, input: {}, requestId: newId() });

async function audited(entityType: string) {
  return test.database.withTenant(DEMO_CLINIC_ID, async (tx) => {
    const found = (await tx.execute(
      sql`select action, before_data as before, after_data as after from audit_log where entity_type = ${entityType} order by seq`,
    )) as unknown as { rows: { action: string; before: unknown; after: unknown }[] };
    return found.rows;
  });
}

const logo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
  await run(
    createClinic,
    {
      name: 'Other Clinic',
      branch: {
        name: 'Main',
        address: '1 Road',
        city: 'Pune',
        state: 'Maharashtra',
        pinCode: '411001',
        phone: '5550000900',
      },
      owner: {
        fullName: 'Dr. Other',
        phone: '5550000901',
        registrationNumber: 'TEST-9',
        isDoctor: true,
      },
    },
    { kind: 'system', clinicId: other },
  );
  const seeded = await read();
  branchId = seeded.hours[0]?.branchId ?? '';
  doctorId = seeded.doctors[0]?.staffId ?? '';
}, 120_000);
afterAll(() => test.database.close());

describe('clinic setup', () => {
  it('starts the demo clinic already set up', async () => {
    const setup = await read();
    expect(setup.hours).toHaveLength(12);
    expect(setup.doctors).toHaveLength(3);
    expect(setup.doctors.every((doctor) => doctor.profile)).toBe(true);
    expect(setup.letterhead?.tagline).toBeTruthy();
    expect(JSON.stringify(setup)).not.toContain('+91');
  });

  it('replaces a branch’s week and records before and after', async () => {
    const periods = [{ day: 7, opens: '10:00', closes: '12:00' }];
    await run(setOpeningHours, { branchId, periods });
    expect((await read()).hours).toEqual([{ branchId, ...periods[0] }]);
    const [entry] = await audited('opening_hours');
    expect(entry).toMatchObject({ action: 'hours.set', after: { periods: ['7 10:00-12:00'] } });
  });

  it('refuses overlapping or backward hours and leaves the old ones', async () => {
    const before = (await read()).hours;
    for (const periods of [
      [{ day: 1, opens: '12:00', closes: '09:00' }],
      [
        { day: 1, opens: '09:00', closes: '12:00' },
        { day: 1, opens: '09:00', closes: '13:00' },
      ],
      [{ day: 8, opens: '09:00', closes: '12:00' }],
    ]) {
      await expect(run(setOpeningHours, { branchId, periods })).rejects.toMatchObject({
        code: 'validation_failed',
      });
    }
    expect((await read()).hours).toEqual(before);
  });

  it('saves a doctor’s fees, and only for a doctor', async () => {
    const profile = {
      qualifications: 'MBBS, MD',
      consultationFeePaise: 70_000,
      followUpFeePaise: 0,
      followUpDays: 5,
    };
    await run(setDoctorProfile, { staffId: doctorId, ...profile });
    const saved = (await read()).doctors.find((doctor) => doctor.staffId === doctorId);
    expect(saved?.profile).toEqual(profile);
    expect(await audited('doctor_profile')).toMatchObject([
      { before: { consultationFeePaise: 50_000 }, after: profile },
    ]);
    await expect(run(setDoctorProfile, { staffId: newId(), ...profile })).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('saves the letterhead, without a copy of the logo in the log', async () => {
    await run(setLetterhead, { tagline: ' ', footer: 'By appointment', logo });
    expect((await read()).letterhead).toEqual({ tagline: null, footer: 'By appointment', logo });
    expect(JSON.stringify(await audited('letterhead'))).not.toContain('iVBOR');
  });

  it('takes only small PNG or JPEG pictures', async () => {
    for (const bad of [
      'data:image/svg+xml;base64,PHN2Zz4=',
      'data:image/png;base64,PHNjcmlwdD4=',
      'https://example.com/logo.png',
      logo.replace('==', 'A'.repeat(200_000)),
    ]) {
      await expect(
        run(setLetterhead, { tagline: null, footer: null, logo: bad }),
      ).rejects.toMatchObject({ code: 'validation_failed' });
    }
  });

  it('keeps one clinic away from another’s', async () => {
    const theirs = owner(other);
    const setup = await read(theirs);
    expect(setup).toMatchObject({ hours: [], letterhead: null });
    expect(setup.doctors.map((doctor) => doctor.fullName)).toEqual(['Dr. Other']);
    await expect(run(setOpeningHours, { branchId, periods: [] }, theirs)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(
      run(
        setDoctorProfile,
        {
          staffId: doctorId,
          qualifications: null,
          consultationFeePaise: 1,
          followUpFeePaise: 1,
          followUpDays: 1,
        },
        theirs,
      ),
    ).rejects.toMatchObject({ code: 'not_found' });
  });
});
