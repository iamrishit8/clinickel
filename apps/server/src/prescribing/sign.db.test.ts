import { createDemoDrugCatalogue } from '@clinickel/adapters';
import type { AuditPage, Prescription, PrescriptionLine } from '@clinickel/contracts';
import {
  dateOfBirthFromAge,
  emptyPrescription,
  findingsOf,
  newId,
  todayInIndia,
  type Actor,
} from '@clinickel/core';
import { DEMO_CLINIC_ID, listMemberships, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readAudit } from '../audit/queries.ts';
import { addClinicalEntry } from '../encounters/commands.ts';
import { readClinicalSummary } from '../encounters/queries.ts';
import { mergePatients, registerPatient } from '../patients/commands.ts';
import { execute, query } from '../pipeline/command.ts';
import { recordVitals } from '../vitals/commands.ts';
import { readPrescriptions, savePrescription } from './prescriptions.ts';
import { referenceFor } from './reference.ts';
import { safetyOperations } from './safety.ts';
import { lineOf } from './sample.ts';
import { signingOperations } from './sign.ts';

let test: TestDatabase;
let doctor: Actor & { kind: 'staff' };
const today = todayInIndia(new Date());
const reference = referenceFor(createDemoDrugCatalogue());
const { check } = safetyOperations(reference);
const { sign } = signingOperations(reference);

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
  const member = await test.database.withTenant(DEMO_CLINIC_ID, async (tx) =>
    (await listMemberships(tx)).find((one) => one.roles.includes('doctor')),
  );
  if (!member) throw new Error('The demo clinic has no doctor');
  doctor = { kind: 'staff', clinicId: DEMO_CLINIC_ID, staffId: member.id, roles: ['doctor'] };
}, 120_000);
afterAll(() => test.database.close());

let numbers = 7000;
async function patient(age = 40) {
  numbers += 1;
  const input = {
    fullName: `Signed Patient ${String(numbers)}`,
    phone: `+91555000${String(numbers)}`,
    sex: 'female' as const,
    dateOfBirth: dateOfBirthFromAge(age, today),
    dateOfBirthEstimated: false,
    preferredLanguage: 'hi' as const,
  };
  return (await execute(test.database, registerPatient, { actor: doctor, input })).patientId;
}

const line = (salt: string): PrescriptionLine => ({
  ...lineOf(newId()),
  brand: null,
  salts: [{ name: salt, strength: '500 mg' }],
});

const read = (patientId: string) =>
  query(test.database, readPrescriptions, { actor: doctor, input: { patientId } });

async function save(patientId: string, prescription: Prescription) {
  await execute(test.database, savePrescription, {
    actor: doctor,
    input: {
      patientId,
      date: today,
      seen: (await read(patientId)).mine,
      prescription,
    },
    idempotencyKey: newId(),
  });
}

/** Signs what is saved, as a screen that shows the current safety report would. */
async function signShown(patientId: string, checked?: string[]) {
  const { mine } = await read(patientId);
  const report = await query(test.database, check, {
    actor: doctor,
    input: { patientId, items: mine.items },
  });
  return execute(test.database, sign, {
    actor: doctor,
    input: { patientId, date: today, prescription: mine, checked: checked ?? findingsOf(report) },
    idempotencyKey: newId(),
  });
}

const recordAllergy = (patientId: string, name: string) =>
  execute(test.database, addClinicalEntry, {
    actor: doctor,
    input: { patientId, kind: 'allergy', name, note: null },
    idempotencyKey: newId(),
  });

describe('two records signed for on one day, then merged', () => {
  it('keeps both standing and in use, and offers only its own to sign again', async () => {
    const kept = await patient();
    const duplicate = await patient();
    for (const [id, salt] of [
      [kept, 'Paracetamol'],
      [duplicate, 'Amlodipine'],
    ] as const) {
      await save(id, { items: [line(salt)], advice: '' });
      await signShown(id);
    }
    await execute(test.database, mergePatients, {
      actor: doctor,
      input: { keepId: kept, duplicateId: duplicate },
      idempotencyKey: newId(),
    });
    const { signed } = await read(kept);
    expect(signed.map((one) => one.current)).toEqual([true, true]);
    expect(signed.filter((one) => one.mine)).toHaveLength(1);
    const summary = await query(test.database, readClinicalSummary, {
      actor: doctor,
      input: { patientId: kept },
    });
    expect(summary.prescribed).toHaveLength(2);
  });
});

describe('signing', () => {
  it('keeps what was signed, with its letterhead, registration number and gaps', async () => {
    const id = await patient();
    const first = { items: [line('Paracetamol')], advice: 'Rest' };
    await save(id, first);
    await signShown(id);
    const { signed } = await read(id);
    expect(signed).toMatchObject([
      { version: 1, current: true, mine: true, date: today, prescription: first },
    ]);
    expect(signed[0]?.sheet.doctor.registrationNumber).toBeTruthy();
    expect(signed[0]?.sheet.clinic.name).toBeTruthy();
    expect(signed[0]?.sheet.branches.length).toBeGreaterThan(0);
    expect(signed[0]?.safety.notChecked).toEqual([{ what: 'allergies_not_recorded' }]);
  });

  it('prints a child’s recent weight, and none on an adult’s', async () => {
    const sheetOf = async (age: number) => {
      const id = await patient(age);
      await execute(test.database, recordVitals, {
        actor: doctor,
        input: { patientId: id, takenAt: new Date().toISOString(), weightKg: 18.4 },
        idempotencyKey: newId(),
      });
      await save(id, { items: [line('Paracetamol')], advice: '' });
      await signShown(id);
      return (await read(id)).signed[0]?.sheet;
    };
    expect((await sheetOf(5))?.weight).toEqual({ kg: 18.4, date: today });
    expect(await sheetOf(40)).not.toHaveProperty('weight');
  });

  it('makes a new version for a correction and leaves the old one as it was', async () => {
    const id = await patient();
    const first = { items: [line('Paracetamol')], advice: '' };
    await save(id, first);
    await signShown(id);
    await save(id, { ...first, advice: 'Plenty of fluids' });
    // Saved but not signed: the signed one still stands.
    expect((await read(id)).signed).toHaveLength(1);
    await signShown(id);
    const { signed } = await read(id);
    expect(signed.map((one) => [one.version, one.current, one.prescription.advice])).toEqual([
      [2, true, 'Plenty of fluids'],
      [1, false, ''],
    ]);
    const log: AuditPage = await query(test.database, readAudit, {
      actor: { ...doctor, roles: ['owner', 'doctor'] },
      input: { entityId: id },
    });
    expect(log.entries.filter((one) => one.action === 'prescription.sign')).toHaveLength(2);
  });

  it('signs the same content only once', async () => {
    const id = await patient();
    await save(id, { items: [line('Paracetamol')], advice: '' });
    const one = await signShown(id);
    const again = await signShown(id);
    expect(again).toEqual(one);
    expect((await read(id)).signed).toHaveLength(1);
  });

  it('refuses a severe warning with no reason, and keeps the reason given', async () => {
    const id = await patient();
    await recordAllergy(id, 'Penicillin');
    const items = [line('Amoxicillin')];
    await save(id, { items, advice: '' });
    await expect(signShown(id)).rejects.toMatchObject({ code: 'validation_failed' });
    const { warnings } = await query(test.database, check, {
      actor: doctor,
      input: { patientId: id, items },
    });
    const overrides = warnings.map(({ key, lines }) => ({ key, lines, reason: 'Tolerated it' }));
    await save(id, { items, advice: '', overrides });
    await signShown(id);
    expect((await read(id)).signed[0]?.prescription.overrides).toEqual(overrides);
  });

  it('refuses when the check finds what the doctor was not shown', async () => {
    const id = await patient();
    await save(id, { items: [line('Paracetamol')], advice: '' });
    await expect(signShown(id, [])).rejects.toMatchObject({ code: 'conflict' });
    expect((await read(id)).signed).toEqual([]);
  });

  it('refuses what is not saved, empty, or not the asker’s to sign', async () => {
    const id = await patient();
    const sent = (prescription: Prescription, actor: Actor = doctor) =>
      execute(test.database, sign, {
        actor,
        input: { patientId: id, date: today, prescription, checked: [] },
        idempotencyKey: newId(),
      });
    await expect(sent(emptyPrescription())).rejects.toMatchObject({ code: 'validation_failed' });
    await expect(sent({ items: [], advice: 'Unsaved' })).rejects.toMatchObject({
      code: 'conflict',
    });
    for (const role of ['owner', 'receptionist', 'pharmacist'] as const) {
      await expect(sent(emptyPrescription(), { ...doctor, roles: [role] })).rejects.toMatchObject({
        code: 'forbidden',
      });
    }
    await expect(sent(emptyPrescription(), { ...doctor, clinicId: newId() })).rejects.toMatchObject(
      { code: 'not_found' },
    );
  });

  it('can withdraw a signed prescription with an empty version', async () => {
    const id = await patient();
    await save(id, { items: [line('Paracetamol')], advice: '' });
    await signShown(id);
    await save(id, emptyPrescription());
    await signShown(id);
    const { signed } = await read(id);
    expect(signed[0]).toMatchObject({ version: 2, prescription: { items: [] } });
  });
});

describe('signed medicines', () => {
  it('count as current for the summary and the safety check, once signed', async () => {
    const id = await patient();
    const items = [line('Clopidogrel')];
    await save(id, { items, advice: '' });
    const summary = () =>
      query(test.database, readClinicalSummary, { actor: doctor, input: { patientId: id } });
    expect((await summary()).prescribed).toEqual([]);
    await signShown(id);
    expect((await summary()).prescribed).toMatchObject([
      { name: 'Clopidogrel 500 mg', salts: ['Clopidogrel'], date: today },
    ]);

    // Another doctor is warned against it; its own writer is not warned against themself.
    const ask = (actor: Actor) =>
      query(test.database, check, {
        actor,
        input: { patientId: id, items: [line('Ibuprofen')] },
      });
    const other: Actor = { ...doctor, staffId: newId() };
    expect((await ask(other)).warnings.map((one) => one.kind)).toEqual(['interaction']);
    expect((await ask(doctor)).warnings).toEqual([]);
  });

  it('are offered for repeating in place of what was written after signing', async () => {
    const id = await patient();
    await save(id, { items: [line('Paracetamol')], advice: 'Signed words' });
    await signShown(id);
    await save(id, { items: [line('Paracetamol')], advice: 'Unsigned words' });
    const other: Actor = { ...doctor, staffId: newId() };
    const { earlier } = await query(test.database, readPrescriptions, {
      actor: other,
      input: { patientId: id },
    });
    expect(earlier).toMatchObject([{ signed: true, prescription: { advice: 'Signed words' } }]);
  });
});
