import { createDemoDrugCatalogue } from '@clinickel/adapters';
import type { AuditPage } from '@clinickel/contracts';
import { newId, type Actor, type StaffRole } from '@clinickel/core';
import { DEMO_CLINIC_ID, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readAudit } from '../audit/queries.ts';
import { createClinic } from '../identity/commands.ts';
import { execute, query } from '../pipeline/command.ts';
import { medicineOperations } from './medicines.ts';
import { referenceFor } from './reference.ts';

let test: TestDatabase;

const as = (clinicId: string, ...roles: StaffRole[]): Actor => ({
  kind: 'staff',
  clinicId,
  staffId: newId(),
  roles,
});
const doctor = as(DEMO_CLINIC_ID, 'doctor');
const pharmacist = as(DEMO_CLINIC_ID, 'pharmacist');

const medicines = medicineOperations(referenceFor(createDemoDrugCatalogue()));

const search = (text: string, actor = doctor) =>
  query(test.database, medicines.search, { actor, input: { text } });
const list = (actor = doctor) => query(test.database, medicines.list, { actor, input: {} });
const add = (brand: string | null, salt: string, actor = doctor, strength = '5 mg') =>
  execute(test.database, medicines.add, {
    actor,
    input: { brand, salts: [{ name: salt, strength }], form: 'tablet' },
  });
const remove = (medicineId: string, actor = doctor) =>
  execute(test.database, medicines.remove, { actor, input: { medicineId } });

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
}, 120_000);
afterAll(() => test.database.close());

describe('the medicine catalogue', () => {
  it('searches the connected database, forgiving spelling, and says it is invented', async () => {
    const answer = await search('parasetamol 650');
    expect(answer.reference).toEqual({ name: 'Demonstration data', demonstration: true });
    expect(answer.results.length).toBeGreaterThan(0);
    expect(answer.results.every((one) => !one.exact && one.source === 'reference')).toBe(true);
    expect(answer.results.every((one) => one.salts[0]?.strength === '650 mg')).toBe(true);
  });

  it("adds, finds and takes off the clinic's own medicine, and records it", async () => {
    const { id } = await add('Sahyacold', 'Phenylephrine', pharmacist);
    expect((await search('sahyacold')).results).toMatchObject([
      { id, source: 'clinic', exact: true },
    ]);
    expect((await list()).medicines.map((one) => one.id)).toContain(id);

    await remove(id);
    expect((await search('sahyacold')).results).toEqual([]);
    await expect(remove(id)).rejects.toThrow('already been taken off');

    const log = (await query(test.database, readAudit, {
      actor: as(DEMO_CLINIC_ID, 'owner'),
      input: { entityType: 'medicine', entityId: id },
    })) as AuditPage;
    expect(log.entries.map((entry) => entry.action)).toEqual(['medicine.remove', 'medicine.add']);
    expect(log.entries[1]?.after).toEqual({
      brand: 'Sahyacold',
      salts: 'Phenylephrine 5 mg',
      form: 'tablet',
    });
  });

  it('refuses a medicine that is there already, in either list', async () => {
    await add(null, 'Nebivolol');
    await expect(add(null, ' nebivolol ', doctor, '5mg')).rejects.toThrow('already in the');
    await expect(add('Febrinil', 'Paracetamol', doctor, '500 mg')).rejects.toThrow(
      'already in the',
    );
    await expect(add(null, 'x')).rejects.toThrow();
  });

  it('is for those who prescribe and dispense', async () => {
    await expect(add(null, 'Carvedilol', as(DEMO_CLINIC_ID, 'owner'))).rejects.toThrow(
      'permission',
    );
    for (const role of ['receptionist', 'lab', 'accountant'] as const) {
      const actor = as(DEMO_CLINIC_ID, role);
      await expect(search('paracetamol', actor)).rejects.toThrow('permission');
      await expect(add(null, 'Carvedilol', actor)).rejects.toThrow('permission');
    }
  });

  it('keeps each clinic to its own, and gives invented medicines to no real one', async () => {
    const clinicId = newId();
    await execute(test.database, createClinic, {
      actor: { kind: 'system', clinicId },
      input: {
        name: 'Another Clinic',
        branch: {
          name: 'Main',
          address: '1 Example Road',
          city: 'Pune',
          state: 'Maharashtra',
          pinCode: '411001',
          phone: '5550008800',
        },
        owner: { fullName: 'Other Owner', phone: '5550008801', isDoctor: false },
      },
    });
    const other = as(clinicId, 'doctor');
    const { id } = await add('Sahyadrin', 'Torsemide');
    expect(await search('sahyadrin', other)).toEqual({
      reference: null,
      results: [],
      more: false,
    });
    expect((await search('paracetamol', other)).results).toEqual([]);
    expect((await list(other)).medicines).toEqual([]);
    await expect(remove(id, other)).rejects.toThrow('not found');
  });

  it('works with no medicine database connected', async () => {
    const without = medicineOperations(referenceFor(undefined));
    const answer = await query(test.database, without.search, {
      actor: doctor,
      input: { text: 'paracetamol' },
    });
    expect(answer).toMatchObject({ reference: null, results: [] });
  });
});
