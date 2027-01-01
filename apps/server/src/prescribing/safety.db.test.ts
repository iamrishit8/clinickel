import { createDemoDrugCatalogue } from '@clinickel/adapters';
import type { AuditPage, Prescription, PrescriptionLine } from '@clinickel/contracts';
import {
  dateOfBirthFromAge,
  emptyPrescription,
  newId,
  todayInIndia,
  type Actor,
  type StaffRole,
} from '@clinickel/core';
import { DEMO_CLINIC_ID, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readAudit } from '../audit/queries.ts';
import { addClinicalEntry } from '../encounters/commands.ts';
import { registerPatient } from '../patients/commands.ts';
import { execute, query } from '../pipeline/command.ts';
import { readPrescriptions, savePrescription } from './prescriptions.ts';
import { referenceFor } from './reference.ts';
import { safetyOperations } from './safety.ts';
import { lineOf } from './sample.ts';

let test: TestDatabase;

const as = (...roles: StaffRole[]): Actor => ({
  kind: 'staff',
  clinicId: DEMO_CLINIC_ID,
  staffId: newId(),
  roles,
});
const doctor = as('doctor');
const today = todayInIndia(new Date());
const demo = safetyOperations(referenceFor(createDemoDrugCatalogue()));

let numbers = 8000;
async function patient() {
  numbers += 1;
  const input = {
    fullName: `Safety Patient ${String(numbers)}`,
    phone: `+91555000${String(numbers)}`,
    sex: 'female' as const,
    dateOfBirth: dateOfBirthFromAge(40, today),
    dateOfBirthEstimated: false,
    preferredLanguage: 'hi' as const,
  };
  return (await execute(test.database, registerPatient, { actor: doctor, input })).patientId;
}

const record = (patientId: string, kind: 'allergy' | 'medicine', name: string) =>
  execute(test.database, addClinicalEntry, {
    actor: doctor,
    input: { patientId, kind, name, note: null },
    idempotencyKey: newId(),
  });

const line = (salt: string): PrescriptionLine => ({
  ...lineOf(newId()),
  brand: null,
  salts: [{ name: salt, strength: '500 mg' }],
});

const check = (patientId: string, items: PrescriptionLine[], operations = demo, actor = doctor) =>
  query(test.database, operations.check, { actor, input: { patientId, items } });

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
}, 120_000);
afterAll(() => test.database.close());

describe('the safety check', () => {
  it('reads the allergies and current medicines on record', async () => {
    const id = await patient();
    await record(id, 'allergy', 'Penicillin');
    await record(id, 'medicine', 'Clopidogrel 75 mg');
    const report = await check(id, [line('Amoxicillin'), line('Ibuprofen')]);
    expect(report.warnings.map((one) => [one.kind, one.severity])).toEqual([
      ['allergy', 'severe'],
      ['interaction', 'moderate'],
    ]);
    expect(report.notChecked).toEqual([]);
    expect(report.source).toMatchObject({ demonstration: true, updatedOn: expect.any(String) });
  });

  it('says what it could not look at', async () => {
    const id = await patient();
    const report = await check(id, [line('Novelol')]);
    expect(report.notChecked).toEqual([
      { what: 'medicine', name: 'Novelol 500 mg' },
      { what: 'allergies_not_recorded' },
    ]);
  });

  it('is not checked without a database, and never uses invented data for a real clinic', async () => {
    const id = await patient();
    const none = safetyOperations(referenceFor(undefined));
    expect(await check(id, [line('Amoxicillin')], none)).toMatchObject({
      source: null,
      notChecked: [{ what: 'database_missing' }, { what: 'allergies_not_recorded' }],
    });
    const elsewhere: Actor = { ...doctor, clinicId: newId() } as Actor;
    await expect(referenceFor(createDemoDrugCatalogue())(elsewhere)).resolves.toBeNull();
  });

  it('says so when the database is out of date or cannot be read', async () => {
    const id = await patient();
    const old = safetyOperations(
      referenceFor(createDemoDrugCatalogue({ updatedOn: '2020-01-01' })),
    );
    expect((await check(id, [], old)).notChecked).toContainEqual({ what: 'database_stale' });
    const broken = safetyOperations(
      referenceFor({
        ...createDemoDrugCatalogue(),
        safety: () => Promise.reject(new Error('down')),
      }),
    );
    expect((await check(id, [], broken)).notChecked).toContainEqual({ what: 'database_missing' });
  });

  it('is for doctors only, within their own clinic', async () => {
    const id = await patient();
    for (const role of ['owner', 'receptionist', 'pharmacist'] as const) {
      await expect(check(id, [], demo, as(role))).rejects.toMatchObject({ code: 'forbidden' });
    }
    const other = { ...doctor, clinicId: newId() } as Actor;
    await expect(check(id, [], demo, other)).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('a reason for prescribing anyway', () => {
  it('is saved with the prescription and logged', async () => {
    const id = await patient();
    const items = [line('Paracetamol'), line('Paracetamol')];
    const [warning] = (await check(id, items)).warnings;
    if (!warning) throw new Error('Expected a warning');
    const prescription: Prescription = {
      items,
      advice: '',
      overrides: [{ key: warning.key, lines: warning.lines, reason: 'Night dose is separate' }],
    };
    await execute(test.database, savePrescription, {
      actor: doctor,
      input: { patientId: id, date: today, seen: emptyPrescription(), prescription },
      idempotencyKey: newId(),
    });
    const read = await query(test.database, readPrescriptions, {
      actor: doctor,
      input: { patientId: id },
    });
    expect(read.mine).toEqual(prescription);
    const log: AuditPage = await query(test.database, readAudit, {
      actor: as('owner', 'doctor'),
      input: { entityId: id },
    });
    expect(JSON.stringify(log)).toContain(`${warning.key}: Night dose is separate`);
  });
});
