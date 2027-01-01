import type { Appointment, PatientAppointments } from '@clinickel/contracts';
import { newId, type Actor, type StaffRole } from '@clinickel/core';
import { DEMO_CLINIC_ID, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import { mergePatients, registerPatient } from '../patients/commands.ts';
import { execute, query, type Command, type Json, type Query } from '../pipeline/command.ts';
import { addHoliday } from '../schedule/commands.ts';
import {
  bookAppointment,
  cancelAppointment,
  markAppointment,
  moveAppointment,
} from './commands.ts';
import { readDay, readPatientAppointments, readToMove } from './queries.ts';

let test: TestDatabase;
let branchId = '';
let doctorId = '';

// A Monday morning in India; the demo doctors sit Monday to Saturday.
const NOW = new Date('2027-01-04T08:00:00+05:30');
const monday = '2027-01-04';
const tuesday = '2027-01-05';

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
) => query(test.database, definition, { actor: actor('receptionist'), input, requestId: newId() });

const day = (date: string): Promise<Appointment[]> => read(readDay, { branchId, date });

let people = 0;
const patient = async (fullName: string) => {
  people += 1;
  const { patientId } = (await run(registerPatient, {
    fullName,
    phone: `+91555000${String(3000 + people)}`,
    sex: 'female',
    dateOfBirth: null,
    dateOfBirthEstimated: false,
    preferredLanguage: 'en',
    notDuplicates: [],
  })) as { patientId: string };
  return patientId;
};

const booking = (patientId: string, date: string, time: string) => ({
  patientId,
  branchId,
  staffId: doctorId,
  date,
  time,
  channel: 'phone' as const,
});

const book = async (patientId: string, date: string, time: string) =>
  (
    (await run(bookAppointment, booking(patientId, date, time))) as {
      appointmentId: string;
    }
  ).appointmentId;

let times: string[] = [];
const slot = (at: number) => times[at] ?? '';

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
  const found = await test.asOwner<{
    membership_id: string;
    branch_id: string;
    sessions: { day: number; starts: string; slotMinutes: number }[];
  }>('select membership_id, branch_id, sessions from doctor_schedules order by membership_id');
  doctorId = found[0]?.membership_id ?? '';
  branchId = found[0]?.branch_id ?? '';
  const session = found[0]?.sessions.find((one) => one.day === 1);
  const [hour = 0, minute = 0] = (session?.starts ?? '').split(':').map(Number);
  times = [0, 1, 2, 3].map((at) => {
    const total = hour * 60 + minute + at * (session?.slotMinutes ?? 0);
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  });
}, 120_000);
afterAll(async () => {
  vi.useRealTimers();
  await test.database.close();
});

describe('booking', () => {
  it('takes a free slot once, even when asked twice', async () => {
    const asha = await patient('Asha Kulkarni');
    const input = booking(asha, monday, slot(0));
    const key = newId();
    const desk = actor('receptionist');
    const first = await run(bookAppointment, input, desk, key);
    expect(await run(bookAppointment, input, desk, key)).toEqual(first);
    expect(await day(monday)).toMatchObject([
      { time: slot(0), status: 'booked', patient: { fullName: 'Asha Kulkarni' }, problem: null },
    ]);

    const other = await patient('Bela Joshi');
    await expect(book(other, monday, slot(0))).rejects.toMatchObject({ code: 'conflict' });
    // The same person twice with one doctor in a day.
    await expect(book(asha, monday, slot(1))).rejects.toMatchObject({ code: 'conflict' });
  });

  it('refuses a past time, no slot, an unknown doctor and the wrong role', async () => {
    const id = await patient('Chitra Rao');
    await expect(book(id, '2027-01-01', slot(0))).rejects.toMatchObject({
      code: 'validation_failed',
    });
    await expect(book(id, monday, '23:45')).rejects.toMatchObject({ code: 'conflict' });
    await expect(
      run(bookAppointment, { ...booking(id, monday, slot(1)), staffId: newId() }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await expect(
      run(bookAppointment, { ...booking(id, monday, slot(1)), channel: 'online' }),
    ).rejects.toMatchObject({ code: 'validation_failed' });
    await expect(
      run(bookAppointment, booking(id, monday, slot(1)), actor('lab')),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('lets only one of two desks have a slot', async () => {
    const [a, b] = [await patient('Deepa Nair'), await patient('Esha Shah')];
    const both = await Promise.allSettled([book(a, tuesday, slot(0)), book(b, tuesday, slot(0))]);
    expect(both.map((one) => one.status).sort()).toEqual(['fulfilled', 'rejected']);
  });
});

describe('changing a booking', () => {
  const seen = (appointmentId: string, date: string, time: string) => ({
    appointmentId,
    seen: { date, time },
  });

  it('moves it, refusing a stale screen or a taken slot', async () => {
    const id = await book(await patient('Farah Khan'), tuesday, slot(1));
    const to = { branchId, staffId: doctorId, date: tuesday };
    await expect(
      run(moveAppointment, { ...seen(id, tuesday, slot(1)), ...to, time: slot(0) }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await run(moveAppointment, { ...seen(id, tuesday, slot(1)), ...to, time: slot(2) });
    await expect(
      run(cancelAppointment, { ...seen(id, tuesday, slot(1)), reason: 'patient' }),
    ).rejects.toMatchObject({ code: 'conflict' });
    expect((await day(tuesday)).map((one) => one.time)).toEqual([slot(0), slot(2)]);
  });

  it('frees the slot of a cancelled one, and records why', async () => {
    const id = await book(await patient('Gita Iyer'), tuesday, slot(3));
    await run(cancelAppointment, { ...seen(id, tuesday, slot(3)), reason: 'patient' });
    await book(await patient('Hema Das'), tuesday, slot(3));
    const entries = await test.asOwner<{ action: string; after_data: { cancelReason?: string } }>(
      'select action, after_data from audit_log where entity_id = $1 order by seq',
      [id],
    );
    expect(entries.map((entry) => entry.action)).toEqual([
      'appointment.book',
      'appointment.cancel',
    ]);
    expect(entries[1]?.after_data.cancelReason).toBe('patient');
  });

  it('records a no-show once the time has come, and takes it back', async () => {
    const id = await book(await patient('Indu Menon'), monday, slot(2));
    const mark = (noShow: boolean) =>
      run(markAppointment, { ...seen(id, monday, slot(2)), noShow });
    await expect(mark(true)).rejects.toMatchObject({ code: 'validation_failed' });
    vi.setSystemTime(new Date(`${monday}T23:00:00+05:30`));
    await mark(true);
    expect((await day(monday)).find((one) => one.id === id)?.status).toBe('no_show');
    await mark(false);
    expect((await day(monday)).find((one) => one.id === id)?.status).toBe('booked');
    vi.setSystemTime(NOW);
  });
});

describe('what the desk is shown', () => {
  it('follows a patient across merged records, and notes who was seen', async () => {
    const keep = await patient('Jaya Pillai');
    const old = await patient('Jaya P');
    await book(old, '2027-01-06', slot(0));
    await run(mergePatients, { keepId: keep, duplicateId: old }, actor('owner'));
    const answer: PatientAppointments = await read(readPatientAppointments, { patientId: old });
    expect(answer.patient.id).toBe(keep);
    expect(answer.upcoming).toMatchObject([{ date: '2027-01-06', patient: { id: keep } }]);
    await expect(book(keep, '2027-01-06', slot(1))).rejects.toMatchObject({ code: 'conflict' });
    const [views] = await test.asOwner<{ count: number }>(
      `select count(*)::int as count from audit_log
        where action = 'appointment.list' and entity_id = $1`,
      [keep],
    );
    expect(views?.count).toBeGreaterThan(0);
  });

  it('lists what a holiday or a clash leaves to be moved', async () => {
    const date = '2027-01-07';
    const id = await book(await patient('Kala Bose'), date, slot(0));
    expect(await read(readToMove, {})).toEqual([]);
    await run(addHoliday, { staffId: doctorId, branchId: null, from: date, to: date, reason: 'x' });
    expect(await read(readToMove, {})).toMatchObject([{ id, problem: 'holiday' }]);

    // Two sides apart booked one slot; sync keeps both.
    const second = await patient('Mala Roy');
    const other = await book(await patient('Lata Sen'), '2027-01-08', slot(0));
    await test.database.withTenant(DEMO_CLINIC_ID, (tx) =>
      tx.execute(sql`insert into appointments
          (clinic_id, patient_id, branch_id, membership_id, date, time, channel)
        select clinic_id, ${second}::uuid, branch_id, membership_id, date, time, channel
        from appointments where id = ${other}`),
    );
    const clashing = (await read(readToMove, {})).filter((one) => one.problem === 'clash');
    expect(clashing).toHaveLength(2);
  });
});
