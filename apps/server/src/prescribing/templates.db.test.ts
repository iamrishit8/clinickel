import type { AuditPage, Prescription } from '@clinickel/contracts';
import {
  dateOfBirthFromAge,
  emptyPrescription,
  newId,
  todayInIndia,
  type Actor,
} from '@clinickel/core';
import { DEMO_CLINIC_ID, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readAudit } from '../audit/queries.ts';
import { registerPatient } from '../patients/commands.ts';
import { execute, query } from '../pipeline/command.ts';
import { savePrescription } from './prescriptions.ts';
import { lineOf } from './sample.ts';
import { readHabits, removeTemplate, saveTemplate } from './templates.ts';

let test: TestDatabase;

const aDoctor = (): Actor => ({
  kind: 'staff',
  clinicId: DEMO_CLINIC_ID,
  staffId: newId(),
  roles: ['doctor'],
});
const today = todayInIndia(new Date());

let numbers = 8000;
async function patient(age: number | null) {
  numbers += 1;
  const input = {
    fullName: `Habit Patient ${String(numbers)}`,
    phone: `+91555000${String(numbers)}`,
    sex: 'female' as const,
    dateOfBirth: age === null ? null : dateOfBirthFromAge(age, today),
    dateOfBirthEstimated: false,
    preferredLanguage: 'hi' as const,
  };
  return (await execute(test.database, registerPatient, { actor: aDoctor(), input })).patientId;
}

const written = (brand: string, dose = '1 tablet'): Prescription => ({
  items: [{ ...lineOf(newId()), brand, dose }],
  advice: '',
});

const prescribe = (actor: Actor, patientId: string, prescription: Prescription) =>
  execute(test.database, savePrescription, {
    actor,
    input: { patientId, date: today, seen: emptyPrescription(), prescription },
    idempotencyKey: newId(),
  });
const habits = (actor: Actor) => query(test.database, readHabits, { actor, input: {} });
const keep = (actor: Actor, name: string, prescription = written('Demol'), key = newId()) =>
  execute(test.database, saveTemplate, {
    actor,
    input: { name, prescription },
    idempotencyKey: key,
  });
const remove = (actor: Actor, templateId: string) =>
  execute(test.database, removeTemplate, {
    actor,
    input: { templateId },
    idempotencyKey: newId(),
  });

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
}, 120_000);
afterAll(() => test.database.close());

describe('templates', () => {
  it('are kept by name for their writer alone, and taken off', async () => {
    const doctor = aDoctor();
    const prescription = { ...written('Demol'), advice: 'Fluids' };
    const key = newId();
    const { id } = await keep(doctor, ' Fever ', prescription, key);
    await keep(doctor, 'Fever', prescription, key);
    expect((await habits(doctor)).templates).toEqual([{ id, name: 'Fever', prescription }]);
    expect((await habits(aDoctor())).templates).toEqual([]);
    await expect(remove(aDoctor(), id)).rejects.toMatchObject({ code: 'not_found' });

    await expect(keep(doctor, 'fever')).rejects.toMatchObject({ code: 'conflict' });
    await remove(doctor, id);
    expect((await habits(doctor)).templates).toEqual([]);
    await expect(remove(doctor, id)).rejects.toMatchObject({ code: 'not_found' });
    await keep(doctor, 'Fever');
  });

  it('are refused empty or with a line that does not say enough', async () => {
    const doctor = aDoctor();
    await expect(keep(doctor, 'Nothing', emptyPrescription())).rejects.toMatchObject({
      code: 'validation_failed',
    });
    const bare = written('Demol');
    bare.items = [{ ...lineOf(newId()), frequency: '' }];
    await expect(keep(doctor, 'Bare', bare)).rejects.toMatchObject({ code: 'validation_failed' });
  });

  it('are logged, and never removed from the database', async () => {
    const doctor = aDoctor();
    const { id } = await keep(doctor, 'Logged');
    await remove(doctor, id);
    const log: AuditPage = await query(test.database, readAudit, {
      actor: {
        kind: 'staff',
        clinicId: DEMO_CLINIC_ID,
        staffId: newId(),
        roles: ['owner', 'doctor'],
      },
      input: { entityId: id },
    });
    expect(log.entries).toHaveLength(2);
    expect(JSON.stringify(log.entries)).toContain('Demol');
    await expect(
      test.database.withTenant(DEMO_CLINIC_ID, (tx) =>
        tx.execute(sql`delete from prescription_templates`),
      ),
    ).rejects.toThrow();
  });
});

describe('usual medicines', () => {
  it('come from the asking doctor, with doses learnt from adults only', async () => {
    const doctor = aDoctor();
    await prescribe(doctor, await patient(40), written('Usual', '2 tablets'));
    await prescribe(doctor, await patient(6), written('Usual', 'a quarter'));
    await prescribe(doctor, await patient(6), written('Childonly', 'a quarter'));
    await prescribe(doctor, await patient(null), written('Ageless'));
    await prescribe(aDoctor(), await patient(40), written('Theirs'));

    const { medicines } = await habits(doctor);
    expect(medicines.map(({ brand, times, usual }) => [brand, times, usual?.dose])).toEqual(
      expect.arrayContaining([
        ['Usual', 2, '2 tablets'],
        ['Childonly', 1, undefined],
        ['Ageless', 1, undefined],
      ]),
    );
    expect(medicines[0]?.brand).toBe('Usual');
    expect(medicines).toHaveLength(3);
  });
});
