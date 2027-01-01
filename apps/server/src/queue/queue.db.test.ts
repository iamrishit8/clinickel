import type { Queue } from '@clinickel/contracts';
import { newId, type Actor, type StaffRole } from '@clinickel/core';
import { DEMO_CLINIC_ID, insertSyncHub, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import { bookAppointment, cancelAppointment } from '../appointments/commands.ts';
import { mergePatients, registerPatient } from '../patients/commands.ts';
import { execute, query, type Command, type Json, type Query } from '../pipeline/command.ts';
import { addHoliday } from '../schedule/commands.ts';
import { checkIn, moveToken } from './commands.ts';
import { readQueue } from './queries.ts';

let test: TestDatabase;
let branchId = '';
let doctorId = '';
let otherDoctorId = '';

// A Monday morning in India; the demo doctors sit Monday to Saturday.
const NOW = new Date('2027-01-04T08:00:00+05:30');
const today = '2027-01-04';

const actor = (...roles: StaffRole[]): Actor => ({
  kind: 'staff',
  clinicId: DEMO_CLINIC_ID,
  staffId: newId(),
  roles,
});

const run = <Schema extends z.ZodType, Result extends Json>(
  command: Command<Schema, Result>,
  input: unknown,
  as: Actor = actor('receptionist'),
  idempotencyKey = newId(),
) => execute(test.database, command, { actor: as, input, idempotencyKey, requestId: newId() });

const read = <Schema extends z.ZodType, Result>(
  definition: Query<Schema, Result>,
  input: unknown,
  as: Actor = actor('receptionist'),
) => query(test.database, definition, { actor: as, input, requestId: newId() });

const queue = (as?: Actor): Promise<Queue> => read(readQueue, { branchId }, as);

let people = 0;
const patient = async (newPatientId?: string) => {
  people += 1;
  const { patientId } = (await run(registerPatient, {
    fullName: `Person ${String(people)}`,
    phone: `+91555000${String(4000 + people)}`,
    sex: 'female',
    dateOfBirth: null,
    dateOfBirthEstimated: false,
    preferredLanguage: 'en',
    notDuplicates: [],
    ...(newPatientId && { newPatientId }),
  })) as { patientId: string };
  return patientId;
};

const arrival = (patientId: string, more: object = {}) => ({
  patientId,
  branchId,
  staffId: doctorId,
  date: today,
  ...more,
});

const arrive = async (patientId: string, more?: object) =>
  (await run(checkIn, arrival(patientId, more))) as { entryId: string; number: number };

const move = (entryId: string, from: string, to: string) => run(moveToken, { entryId, from, to });

const entryOf = async (entryId: string) =>
  (await queue()).entries.find((one) => one.id === entryId);

const count = async (statement: ReturnType<typeof sql>) => {
  const result = await test.database.withTenant(DEMO_CLINIC_ID, (tx) => tx.execute(statement));
  return Number((result as unknown as { rows: { n: string }[] }).rows[0]?.n);
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
  await test.database.withTenant(DEMO_CLINIC_ID, async (tx) => {
    const result = (await tx.execute(sql`
      select s.branch_id, s.membership_id from doctor_schedules s order by s.membership_id`)) as unknown as {
      rows: { branch_id: string; membership_id: string }[];
    };
    branchId = result.rows[0]?.branch_id ?? '';
    const here = result.rows.filter((row) => row.branch_id === branchId);
    doctorId = here[0]?.membership_id ?? '';
    otherDoctorId = here[1]?.membership_id ?? '';
  });
});

afterAll(async () => {
  vi.useRealTimers();
  await test.database.close();
});

describe('giving tokens', () => {
  it('numbers each doctor’s day from one', async () => {
    const first = await arrive(await patient());
    const second = await arrive(await patient());
    const other = await arrive(await patient(), { staffId: otherDoctorId });
    expect([first.number, second.number, other.number]).toEqual([1, 2, 1]);
  });

  it('never gives one number twice to desks working at once', async () => {
    const ids = [await patient(), await patient(), await patient(), await patient()];
    const given = await Promise.all(ids.map((id) => arrive(id)));
    expect(new Set(given.map((one) => one.number)).size).toBe(4);
  });

  it('answers a repeated request with the same token', async () => {
    const id = await patient();
    const key = newId();
    const desk = actor('receptionist');
    const first = await run(checkIn, arrival(id), desk, key);
    expect(await run(checkIn, arrival(id), desk, key)).toEqual(first);
    expect(await count(sql`select count(*) n from queue_entries where patient_id = ${id}`)).toBe(1);
  });

  it('goes past a number the device has seen and this database has not', async () => {
    const { number } = await arrive(await patient(), { lastNumber: 40 });
    expect(number).toBe(41);
    expect((await arrive(await patient())).number).toBe(42);
  });

  it('refuses a second open token, and another day’s', async () => {
    const id = await patient();
    const { entryId } = await arrive(id);
    await expect(arrive(id)).rejects.toMatchObject({ code: 'conflict' });
    await expect(arrive(await patient(), { date: '2027-01-03' })).rejects.toMatchObject({
      code: 'validation_failed',
    });
    // Seen and back again with a report is a new token.
    await move(entryId, 'waiting', 'consulting');
    await move(entryId, 'consulting', 'done');
    await arrive(id);
    await expect(move(entryId, 'done', 'consulting')).rejects.toMatchObject({ code: 'conflict' });
  });

  it('sees one person behind two merged records', async () => {
    const [keepId, duplicateId] = [await patient(), await patient()];
    await arrive(duplicateId);
    await run(mergePatients, { keepId, duplicateId }, actor('owner'));
    await expect(arrive(keepId)).rejects.toMatchObject({ code: 'conflict' });
  });

  it('accepts an ID made on the device for someone registered while it was away', async () => {
    const made = newId();
    expect(await patient(made)).toBe(made);
    await arrive(made);
  });

  it('gives none when the doctor is away', async () => {
    await run(
      addHoliday,
      { branchId, staffId: otherDoctorId, from: today, to: today, reason: 'Ill' },
      actor('owner'),
    );
    await expect(arrive(await patient(), { staffId: otherDoctorId })).rejects.toMatchObject({
      code: 'conflict',
    });
  });

  it('is not open to other roles', async () => {
    await expect(run(checkIn, arrival(await patient()), actor('pharmacist'))).rejects.toMatchObject(
      { code: 'forbidden' },
    );
    await expect(queue(actor('accountant'))).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('through the day', () => {
  it('records each step and keeps one patient with the doctor', async () => {
    const first = await arrive(await patient());
    const second = await arrive(await patient());
    await move(first.entryId, 'waiting', 'vitals');
    await move(first.entryId, 'vitals', 'ready');
    // The desk that still sees them waiting is told to look again.
    await expect(move(first.entryId, 'waiting', 'vitals')).rejects.toMatchObject({
      code: 'conflict',
    });
    await expect(move(first.entryId, 'ready', 'done')).rejects.toMatchObject({
      code: 'validation_failed',
    });
    // Anyone left with the doctor by the tests above finishes first.
    for (const one of (await queue()).entries) {
      if (one.staffId === doctorId && one.status === 'consulting') {
        await move(one.id, 'consulting', 'done');
      }
    }
    await move(first.entryId, 'ready', 'consulting');
    await expect(move(second.entryId, 'waiting', 'consulting')).rejects.toMatchObject({
      code: 'conflict',
    });
    await move(first.entryId, 'consulting', 'done');
    await move(second.entryId, 'waiting', 'consulting');
    expect((await entryOf(first.entryId))?.status).toBe('done');
    expect(
      await count(sql`select count(*) n from queue_entries where id = ${first.entryId}
        and vitals_at is not null and consulting_at is not null and done_at is not null`),
    ).toBe(1);
    expect(
      await count(sql`select count(*) n from audit_log where entity_id = ${first.entryId}`),
    ).toBe(5);
  });

  it('marks the booking as arrived, and gives it back if they leave', async () => {
    const id = await patient();
    const { appointmentId } = (await run(bookAppointment, {
      ...arrival(id),
      time: '10:00',
      channel: 'phone',
    })) as { appointmentId: string };
    expect((await queue()).expected.map((one) => one.id)).toContain(appointmentId);

    const { entryId } = await arrive(id);
    const status = () =>
      count(sql`select count(*) n from appointments where id = ${appointmentId}
        and status = 'attended'`);
    expect(await status()).toBe(1);
    expect((await entryOf(entryId))?.appointmentTime).toBe('10:00');
    expect((await queue()).expected.map((one) => one.id)).not.toContain(appointmentId);
    // One who has come cannot be cancelled, nor booked again that day.
    await expect(
      run(cancelAppointment, {
        appointmentId,
        seen: { date: today, time: '10:00' },
        reason: 'clinic',
      }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await expect(
      run(bookAppointment, { ...arrival(id), time: '10:15', channel: 'phone' }),
    ).rejects.toMatchObject({ code: 'conflict' });

    await move(entryId, 'waiting', 'left');
    expect(await status()).toBe(0);
    await move(entryId, 'left', 'waiting');
    expect(await status()).toBe(1);
  });

  it('logs who saw each patient once an hour, however often the screen asks', async () => {
    const desk = actor('receptionist');
    const views = () =>
      count(
        sql`select count(*) n from audit_log where actor_id = ${
          desk.kind === 'staff' ? desk.staffId : null
        } and action = 'queue.list'`,
      );
    const { entries, expected } = await queue(desk);
    const first = await views();
    expect(first).toBe(new Set([...entries, ...expected].map((one) => one.patient.id)).size);
    await queue(desk);
    expect(await views()).toBe(first);
    vi.setSystemTime(new Date(NOW.getTime() + 2 * 3_600_000));
    await queue(desk);
    vi.setSystemTime(NOW);
    expect(await views()).toBe(first * 2);
  });

  it('is only read where a clinic hub gives the tokens', async () => {
    const id = await patient();
    await test.database.withTenant(DEMO_CLINIC_ID, (tx) =>
      insertSyncHub(tx, {
        id: newId(),
        clinicId: DEMO_CLINIC_ID,
        name: 'Reception PC',
        keyHash: 'x'.repeat(64),
      }),
    );
    expect((await queue()).issuedHere).toBe(false);
    await expect(arrive(id)).rejects.toMatchObject({ code: 'forbidden' });
    const { entries } = await queue();
    await expect(move(entries[0]?.id ?? '', 'waiting', 'vitals')).rejects.toMatchObject({
      code: 'forbidden',
    });
  });
});
