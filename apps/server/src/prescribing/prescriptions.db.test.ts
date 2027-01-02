import type { AuditPage, Prescription } from '@clinickel/contracts';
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
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readAudit } from '../audit/queries.ts';
import { mergePatients, registerPatient } from '../patients/commands.ts';
import { execute, query } from '../pipeline/command.ts';
import { readPrescriptions, savePrescription } from './prescriptions.ts';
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

let numbers = 7000;
async function patient() {
  numbers += 1;
  const input = {
    fullName: `Script Patient ${String(numbers)}`,
    phone: `+91555000${String(numbers)}`,
    sex: 'female' as const,
    dateOfBirth: dateOfBirthFromAge(40, today),
    dateOfBirthEstimated: false,
    preferredLanguage: 'hi' as const,
  };
  return (await execute(test.database, registerPatient, { actor: as('doctor'), input })).patientId;
}

const written = (...brands: string[]): Prescription => ({
  items: brands.map((brand) => ({ ...lineOf(newId()), brand })),
  advice: '',
});

const save = (
  patientId: string,
  seen: Prescription,
  prescription: Prescription,
  { actor = doctor, date = today, key = newId() } = {},
) =>
  execute(test.database, savePrescription, {
    actor,
    input: { patientId, date, seen, prescription },
    idempotencyKey: key,
  });
const read = (patientId: string, actor = doctor) =>
  query(test.database, readPrescriptions, { actor, input: { patientId } });

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
}, 120_000);
afterAll(() => test.database.close());

describe('prescriptions', () => {
  it('are saved whole and read back as written', async () => {
    const id = await patient();
    expect(await read(id)).toEqual({ today, mine: emptyPrescription(), earlier: [], signed: [] });
    const first = { ...written('Demol', 'Zubinol'), advice: 'Plenty of fluids' };
    await save(id, emptyPrescription(), first);
    expect((await read(id)).mine).toEqual(first);
    const second = { ...first, items: first.items.slice(1) };
    // Saved against what was read back, whose keys the database has put in its own order.
    await save(id, (await read(id)).mine, second);
    expect((await read(id)).mine).toEqual(second);
  });

  it('are not written over unseen', async () => {
    const id = await patient();
    const first = written('Demol');
    await save(id, emptyPrescription(), first);
    await expect(save(id, emptyPrescription(), written('Other'))).rejects.toMatchObject({
      code: 'conflict',
    });
    expect((await read(id)).mine).toEqual(first);
    // The same again is no clash.
    await save(id, emptyPrescription(), first);
  });

  it('are each doctor’s own, and seen by the other doctors', async () => {
    const id = await patient();
    const other = as('doctor');
    await save(id, emptyPrescription(), written('Demol'));
    await save(id, emptyPrescription(), written('Other'), { actor: other });
    const mine = await read(id);
    expect(mine.mine.items.map((line) => line.brand)).toEqual(['Demol']);
    expect(mine.earlier.map((one) => one.prescription.items[0]?.brand)).toEqual(['Other']);
  });

  it('refuse a line that does not say enough', async () => {
    const id = await patient();
    const vague = { items: [{ ...lineOf(newId()), frequency: '10' }], advice: '' };
    await expect(save(id, emptyPrescription(), vague)).rejects.toMatchObject({
      code: 'validation_failed',
    });
    expect((await read(id)).mine).toEqual(emptyPrescription());
  });

  it('are closed to writing after the next day', async () => {
    const id = await patient();
    await expect(
      save(id, emptyPrescription(), written('Demol'), { date: '2020-01-01' }),
    ).rejects.toMatchObject({ code: 'validation_failed' });
  });

  it('are for doctors only', async () => {
    const id = await patient();
    for (const role of ['owner', 'receptionist', 'pharmacist'] as const) {
      await expect(read(id, as(role))).rejects.toMatchObject({ code: 'forbidden' });
      await expect(
        save(id, emptyPrescription(), written('Demol'), { actor: as(role) }),
      ).rejects.toMatchObject({ code: 'forbidden' });
    }
  });

  it('go on the record in use after two records are merged', async () => {
    const keep = await patient();
    const duplicate = await patient();
    await save(duplicate, emptyPrescription(), written('Demol'));
    await execute(test.database, mergePatients, {
      actor: as('owner', 'doctor'),
      input: { keepId: keep, duplicateId: duplicate },
    });
    await save(duplicate, emptyPrescription(), written('Other'));
    const after = await read(keep);
    expect(after.mine.items[0]?.brand).toBe('Other');
    expect(after.earlier.map((one) => one.prescription.items[0]?.brand)).toEqual(['Demol']);
  });

  it('are audited in words, against the patient, with who looked', async () => {
    const id = await patient();
    await save(id, emptyPrescription(), written('Demol'));
    await read(id);
    const log = (actor: Actor): Promise<AuditPage> =>
      query(test.database, readAudit, { actor, input: { entityId: id } });
    const entries = (await log(as('owner', 'doctor'))).entries.filter(
      (entry) => entry.entityType === 'prescription',
    );
    expect(entries.map((entry) => entry.action)).toEqual([
      'prescription.read',
      'prescription.write',
    ]);
    expect(entries[1]?.after).toMatchObject({
      date: today,
      lines: ['Demol (Paracetamol 500 mg) · 1 tablet · 1-0-1 · after food · 5 days'],
    });
    const owners = (await log(as('owner'))).entries.filter(
      (entry) => entry.action === 'prescription.write',
    );
    expect(owners.every((entry) => entry.hidden)).toBe(true);
  });

  it('cannot be removed by the application', async () => {
    await expect(
      test.database.withTenant(DEMO_CLINIC_ID, (tx) => tx.execute(sql`delete from prescriptions`)),
    ).rejects.toThrow();
  });
});
