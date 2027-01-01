import type { Queue } from '@clinickel/contracts';
import { newId, type Actor, type StaffRole } from '@clinickel/core';
import { DEMO_CLINIC_ID, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import { registerPatient } from '../patients/commands.ts';
import { execute, query, type Command, type Json, type Query } from '../pipeline/command.ts';
import { checkIn, moveToken, prioritise } from './commands.ts';
import { readQueue } from './queries.ts';

let test: TestDatabase;
let branchId = '';
let doctorId = '';

// A Monday morning in India; each test has its own day, so its own queue.
const NOW = new Date('2027-01-04T08:00:00+05:30');
let today = '2027-01-04';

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
  });
});

let day = 4;
beforeEach(() => {
  today = `2027-01-0${String(day)}`;
  vi.setSystemTime(new Date(`${today}T08:00:00+05:30`));
  day += 1;
});

afterAll(async () => {
  vi.useRealTimers();
  await test.database.close();
});

describe('priority', () => {
  const born = async (dateOfBirth: string) => {
    const id = await patient();
    await test.database.withTenant(DEMO_CLINIC_ID, (tx) =>
      tx.execute(sql`update patients set date_of_birth = ${dateOfBirth} where id = ${id}`),
    );
    return id;
  };
  const mark = (entryId: string, from: string, to: string, reason = 'Chest pain') =>
    run(prioritise, { entryId, from, to, reason });
  /** The numbers still to go in, in the order of calling. */
  const order = async () =>
    (await queue()).entries
      .filter((one) => one.turn !== null)
      .sort((a, b) => Number(a.turn) - Number(b.turn))
      .map((one) => one.number);

  it('is given on arrival from sixty, and holds the fairness rule as patients are called', async () => {
    const first = await arrive(await patient());
    await arrive(await patient());
    const third = await arrive(await born('1950-05-01'));
    await arrive(await born('1961-01-01'));
    expect(await entryOf(third.entryId)).toMatchObject({
      priority: 'elderly',
      priorityReason: null,
      turn: 1,
    });
    expect(await order()).toEqual([3, 1, 4, 2]);

    await move(third.entryId, 'waiting', 'consulting');
    await move(third.entryId, 'consulting', 'done');
    // One has just gone ahead, so the next is whoever came first.
    expect(await order()).toEqual([1, 4, 2]);
    await move(first.entryId, 'waiting', 'consulting');
    expect(await order()).toEqual([4, 2]);
  });

  it('records why an emergency goes first, and why the mark was taken away', async () => {
    await arrive(await patient());
    const second = await arrive(await patient());
    await mark(second.entryId, 'none', 'emergency');
    expect(await entryOf(second.entryId)).toMatchObject({
      priority: 'emergency',
      priorityReason: 'Chest pain',
      turn: 1,
    });
    await mark(second.entryId, 'emergency', 'none', 'Marked by mistake');
    expect(await order()).toEqual([1, 2]);
    expect(
      await count(sql`
        select count(*) as n from audit_log
        where action = 'queue.prioritise' and entity_id = ${second.entryId}
          and after_data ->> 'priorityReason' in ('Chest pain', 'Marked by mistake')`),
    ).toBe(2);
  });

  it('refuses a stale, reasonless or late change, and other roles', async () => {
    const { entryId } = await arrive(await patient());
    await expect(mark(entryId, 'none', 'emergency', '  ')).rejects.toMatchObject({
      code: 'validation_failed',
    });
    await expect(mark(entryId, 'elderly', 'emergency')).rejects.toMatchObject({ code: 'conflict' });
    await expect(mark(entryId, 'none', 'none')).rejects.toMatchObject({
      code: 'validation_failed',
    });
    await expect(
      run(
        prioritise,
        { entryId, from: 'none', to: 'emergency', reason: 'Fall' },
        actor('pharmacist'),
      ),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await move(entryId, 'waiting', 'consulting');
    await expect(mark(entryId, 'none', 'emergency')).rejects.toMatchObject({ code: 'conflict' });
  });
});

describe('the wait', () => {
  const at = (date: string, time: string) => vi.setSystemTime(new Date(`${date}T${time}:00+05:30`));
  const waitOf = async (entryId: string) => (await entryOf(entryId))?.wait;

  it('comes from how long this doctor has been taking, today or on earlier days', async () => {
    const tokens: string[] = [];
    at(today, '09:00');
    for (let n = 0; n < 7; n += 1) tokens.push((await arrive(await patient())).entryId);
    const last = tokens[6] ?? '';
    expect(await waitOf(last)).toEqual({ state: 'not_started' });

    // Five consultations of eight minutes, one after another.
    for (const [index, entryId] of tokens.slice(0, 5).entries()) {
      at(today, `09:${String(index * 8).padStart(2, '0')}`);
      await move(entryId, 'waiting', 'consulting');
      if (index === 4) expect(await waitOf(last)).toEqual({ state: 'unknown' });
      at(today, `09:${String((index + 1) * 8).padStart(2, '0')}`);
      await move(entryId, 'consulting', 'done');
    }
    await move(tokens[5] ?? '', 'waiting', 'consulting');
    at(today, '09:42');
    expect(await waitOf(last)).toEqual({ state: 'expected', from: 5, to: 10 });
    expect(await waitOf(tokens[5] ?? '')).toBeNull();

    // The next morning there is nothing from today yet, so the days before are used.
    today = today.replace(/\d\d$/, (date) => String(Number(date) + 1).padStart(2, '0'));
    day += 1;
    at(today, '09:00');
    const first = await arrive(await patient());
    const second = await arrive(await patient());
    await move(first.entryId, 'waiting', 'consulting');
    expect(await waitOf(second.entryId)).toEqual({ state: 'expected', from: 5, to: 10 });
  });
});
