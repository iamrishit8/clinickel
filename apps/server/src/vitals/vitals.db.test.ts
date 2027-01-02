import type { AuditPage, RecordVitals } from '@clinickel/contracts';
import {
  dateOfBirthFromAge,
  newId,
  todayInIndia,
  type Actor,
  type StaffRole,
} from '@clinickel/core';
import { DEMO_CLINIC_ID, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readAudit } from '../audit/queries.ts';
import { mergePatients, registerPatient, unmergePatient } from '../patients/commands.ts';
import { execute, query } from '../pipeline/command.ts';
import { recordVitals, strikeVitals } from './commands.ts';
import { readVitals } from './queries.ts';
import { recentWeight } from './readings.ts';

let test: TestDatabase;

const as = (...roles: StaffRole[]): Actor => ({
  kind: 'staff',
  clinicId: DEMO_CLINIC_ID,
  staffId: newId(),
  roles,
});
const doctor = as('doctor');
const desk = as('receptionist');

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
}, 60_000);
afterAll(() => test.database.close());

let numbers = 7000;
async function patient() {
  numbers += 1;
  const input = {
    fullName: `Vitals Patient ${String(numbers)}`,
    phone: `+91555000${String(numbers)}`,
    sex: 'male' as const,
    dateOfBirth: dateOfBirthFromAge(4, todayInIndia(new Date())),
    dateOfBirthEstimated: false,
    preferredLanguage: 'hi' as const,
  };
  return (await execute(test.database, registerPatient, { actor: desk, input })).patientId;
}

const record = (
  patientId: string,
  values: Partial<RecordVitals>,
  { actor = desk, at = new Date(), key }: { actor?: Actor; at?: Date; key?: string } = {},
) =>
  execute(test.database, recordVitals, {
    actor,
    input: { patientId, takenAt: at.toISOString(), ...values },
    ...(key && { idempotencyKey: key }),
  });
const read = (patientId: string, actor = doctor) =>
  query(test.database, readVitals, { actor, input: { patientId } });
const strike = (readingId: string, actor = doctor) =>
  execute(test.database, strikeVitals, { actor, input: { readingId } });

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);

describe('vital signs', () => {
  it('records what was measured, latest measured first', async () => {
    const id = await patient();
    await record(id, { weightKg: 16.2, temperatureF: 100.4 });
    // Measured earlier, sent later, as after an outage.
    await record(id, { weightKg: 15.8 }, { at: daysAgo(3), actor: doctor });
    const { readings } = await read(id, desk);
    expect(readings.map((one) => one.values.weightKg)).toEqual([16.2, 15.8]);
    expect(readings[0]?.values).toMatchObject({ temperatureF: 100.4, pulse: null });
  });

  it('records a reading sent twice only once', async () => {
    const id = await patient();
    const key = newId();
    const at = new Date();
    await record(id, { pulse: 90 }, { at, key });
    await record(id, { pulse: 90 }, { at, key });
    expect((await read(id)).readings).toHaveLength(1);
  });

  it('refuses a time that cannot be right, and other roles', async () => {
    const id = await patient();
    await expect(record(id, { pulse: 90 }, { at: daysAgo(-1) })).rejects.toMatchObject({
      code: 'validation_failed',
    });
    await expect(record(id, { pulse: 90 }, { at: daysAgo(40) })).rejects.toMatchObject({
      code: 'validation_failed',
    });
    for (const actor of [as('owner'), as('pharmacist'), as('lab'), as('accountant')]) {
      await expect(record(id, { pulse: 90 }, { actor })).rejects.toMatchObject({
        code: 'forbidden',
      });
      await expect(read(id, actor)).rejects.toMatchObject({ code: 'forbidden' });
    }
  });

  it('strikes a wrong reading without changing it, once', async () => {
    const id = await patient();
    const wrong = await record(id, { weightKg: 61 });
    await record(id, { weightKg: 16 });
    await strike(wrong.id);
    expect((await read(id)).readings.map((one) => one.values.weightKg)).toEqual([16]);
    await expect(strike(wrong.id)).rejects.toMatchObject({ code: 'conflict' });
    await expect(strike(newId())).rejects.toMatchObject({ code: 'not_found' });
  });

  it('follows merged records, and returns with an unmerge', async () => {
    const [kept, other] = [await patient(), await patient()];
    await record(other, { heightCm: 101.5 });
    await execute(test.database, mergePatients, {
      actor: doctor,
      input: { keepId: kept, duplicateId: other },
    });
    expect((await read(kept)).readings).toHaveLength(1);
    // Sent for the old record after the merge.
    await record(other, { pulse: 88 });
    expect((await read(kept)).readings).toHaveLength(2);
    await execute(test.database, unmergePatient, { actor: doctor, input: { patientId: other } });
    expect((await read(other)).readings.map((one) => one.values.heightCm)).toEqual([101.5]);
  });

  it('gives a prescription only a recent weight', async () => {
    const id = await patient();
    await record(id, { weightKg: 14 }, { at: daysAgo(20) });
    await record(id, { pulse: 90 });
    const today = todayInIndia(new Date());
    const weight = await test.database.withTenant(DEMO_CLINIC_ID, (tx) =>
      recentWeight(tx, id, today),
    );
    expect(weight).toEqual({ kg: 14, date: todayInIndia(daysAgo(20)) });
  });

  it('is in the activity log, with the values hidden from an owner who is not a doctor', async () => {
    const id = await patient();
    await record(id, { spo2: 97 });
    await read(id);
    const log = async (...roles: StaffRole[]) =>
      (await query(test.database, readAudit, {
        actor: as(...roles),
        input: { entityType: 'vitals', entityId: id },
      })) as AuditPage;
    const entries = (await log('owner')).entries.filter((one) => one.entityType === 'vitals');
    expect(entries.map((one) => one.action).sort()).toEqual(['vitals.read', 'vitals.record']);
    expect(JSON.stringify(entries)).not.toContain('spo2');
    expect(JSON.stringify((await log('owner', 'doctor')).entries)).toContain('"spo2":97');
  });
});
