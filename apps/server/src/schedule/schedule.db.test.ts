import type { ClinicSetup, SessionInput } from '@clinickel/contracts';
import { newId, todayInIndia, type Actor, type Holiday, type StaffRole } from '@clinickel/core';
import { DEMO_CLINIC_ID, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { addBranch } from '../identity/commands.ts';
import { readSetup } from '../identity/setup.ts';
import { execute, query, type Command, type Json } from '../pipeline/command.ts';
import { addHoliday, cancelHoliday, readHolidays, setDoctorSchedule } from './commands.ts';

let test: TestDatabase;
let branchId = '';
let doctorId = '';

const actor = (...roles: StaffRole[]): Actor => ({
  kind: 'staff',
  clinicId: DEMO_CLINIC_ID,
  staffId: newId(),
  roles,
});

const run = <Schema extends z.ZodType, Result extends Json>(
  command: Command<Schema, Result>,
  input: unknown,
  as: Actor = actor('owner'),
) =>
  execute(test.database, command, {
    actor: as,
    input,
    idempotencyKey: newId(),
    requestId: newId(),
  });

const schedules = async () => {
  const setup: ClinicSetup = await query(test.database, readSetup, {
    actor: actor('owner'),
    input: {},
    requestId: newId(),
  });
  return setup.schedules;
};

const holidays = async (): Promise<Holiday[]> =>
  query(test.database, readHolidays, { actor: actor('lab'), input: {}, requestId: newId() });

const audited = (entityType: string) =>
  test.database.withTenant(DEMO_CLINIC_ID, async (tx) => {
    const found = (await tx.execute(
      sql`select action, before_data as before, after_data as after from audit_log where entity_type = ${entityType} order by seq`,
    )) as unknown as { rows: { action: string; before: unknown; after: unknown }[] };
    return found.rows;
  });

const session: SessionInput = {
  day: 1,
  starts: '09:00',
  ends: '11:00',
  slotMinutes: 15,
  walkInQuota: 2,
  onlineQuota: 3,
};

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
  const seeded = await schedules();
  branchId = seeded[0]?.branchId ?? '';
  doctorId = seeded[0]?.staffId ?? '';
}, 120_000);
afterAll(() => test.database.close());

describe('a doctor’s week', () => {
  const mine = async (at = branchId) =>
    (await schedules()).find((one) => one.staffId === doctorId && one.branchId === at)?.sessions;

  it('is seeded for every demo doctor', async () => {
    expect(await schedules()).toHaveLength(3);
  });

  it('is replaced as a whole, with before and after recorded', async () => {
    await run(setDoctorSchedule, { staffId: doctorId, branchId, sessions: [session] });
    expect(await mine()).toEqual([session]);
    const [entry] = await audited('doctor_schedule');
    expect(entry).toMatchObject({
      action: 'schedule.set',
      after: { sessions: ['1 09:00-11:00, 15 min, walk-in 2, online 3'] },
    });
  });

  it('is refused if wrong, leaving what was there', async () => {
    for (const sessions of [
      [{ ...session, ends: '08:00' }],
      [{ ...session, walkInQuota: 6, onlineQuota: 3 }],
      [session, { ...session, starts: '10:00', ends: '12:00' }],
      [{ ...session, slotMinutes: 1 }],
      [{ ...session, walkInQuota: -1 }],
    ]) {
      await expect(
        run(setDoctorSchedule, { staffId: doctorId, branchId, sessions }),
      ).rejects.toMatchObject({ code: 'validation_failed' });
    }
    expect(await mine()).toEqual([session]);
  });

  it('never puts a doctor at two branches at once', async () => {
    const { branchId: id } = (await run(addBranch, {
      name: 'Aundh',
      address: '2 Example Road',
      city: 'Pune',
      state: 'Maharashtra',
      pinCode: '411007',
      phone: '5550000700',
    })) as { branchId: string };
    const save = (sessions: SessionInput[]) =>
      run(setDoctorSchedule, { staffId: doctorId, branchId: id, sessions });
    await expect(save([{ ...session, starts: '10:00' }])).rejects.toMatchObject({
      code: 'validation_failed',
    });
    await save([{ ...session, starts: '11:00', ends: '13:00' }]);
    expect(await mine(id)).toHaveLength(1);
    expect(await mine()).toEqual([session]);

    // A closed branch's week is kept, but is no longer offered and blocks nothing.
    await test.database.withTenant(DEMO_CLINIC_ID, (tx) =>
      tx.execute(sql`update branches set active = false where id = ${id}`),
    );
    expect(await mine(id)).toBeUndefined();
    await run(setDoctorSchedule, {
      staffId: doctorId,
      branchId,
      sessions: [{ ...session, ends: '12:00' }],
    });
    expect(await mine()).toHaveLength(1);
  });

  it('belongs to a doctor, and is set by the owner', async () => {
    await expect(
      run(setDoctorSchedule, { staffId: newId(), branchId, sessions: [] }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      run(setDoctorSchedule, { staffId: doctorId, branchId, sessions: [] }, actor('receptionist')),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('holidays', () => {
  const today = todayInIndia(new Date());
  const leave = { staffId: null, branchId: null, from: today, to: today, reason: 'Festival' };

  it('are added by the desk and cancelled without being removed', async () => {
    const { id } = await run(addHoliday, leave, actor('receptionist'));
    expect(await holidays()).toEqual([{ id, ...leave }]);
    await run(cancelHoliday, { holidayId: id }, actor('receptionist'));
    expect(await holidays()).toEqual([]);
    await expect(run(cancelHoliday, { holidayId: id })).rejects.toMatchObject({
      code: 'not_found',
    });
    expect(await audited('holiday')).toMatchObject([
      { action: 'holiday.add', after: { reason: 'Festival' } },
      { action: 'holiday.cancel', before: { reason: 'Festival' } },
    ]);
  });

  it('refuses days that are backward, past or unknown people', async () => {
    for (const [change, code] of [
      [{ from: '2099-01-02', to: '2099-01-01' }, 'validation_failed'],
      [{ from: '2020-01-01', to: '2020-01-01' }, 'validation_failed'],
      [{ from: '2099-02-30' }, 'validation_failed'],
      [{ reason: ' ' }, 'validation_failed'],
      [{ staffId: newId() }, 'not_found'],
      [{ branchId: newId() }, 'not_found'],
    ] as const) {
      await expect(run(addHoliday, { ...leave, ...change })).rejects.toMatchObject({ code });
    }
    await expect(run(addHoliday, leave, actor('doctor'))).rejects.toMatchObject({
      code: 'forbidden',
    });
    expect(await holidays()).toEqual([]);
  });
});
