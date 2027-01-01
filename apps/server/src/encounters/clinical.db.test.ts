import type { AuditPage } from '@clinickel/contracts';
import {
  dateOfBirthFromAge,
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
import { createClinic } from '../identity/commands.ts';
import { mergePatients, registerPatient, unmergePatient } from '../patients/commands.ts';
import { execute, query } from '../pipeline/command.ts';
import { addClinicalEntry, endClinicalEntry } from './commands.ts';
import { readClinicalSummary } from './queries.ts';

let test: TestDatabase;

const as = (...roles: StaffRole[]): Actor => ({
  kind: 'staff',
  clinicId: DEMO_CLINIC_ID,
  staffId: newId(),
  roles,
});
const doctor = as('doctor');
const owner = as('owner');

let numbers = 6000;
async function patient() {
  numbers += 1;
  const input = {
    fullName: `Summary Patient ${String(numbers)}`,
    phone: `+91555000${String(numbers)}`,
    sex: 'female' as const,
    dateOfBirth: dateOfBirthFromAge(40, todayInIndia(new Date())),
    dateOfBirthEstimated: false,
    preferredLanguage: 'hi' as const,
  };
  return (await execute(test.database, registerPatient, { actor: as('doctor'), input })).patientId;
}

const add = (patientId: string, kind: string, name?: string, actor = doctor) =>
  execute(test.database, addClinicalEntry, {
    actor,
    input: { patientId, kind, ...(name !== undefined && { name }) },
  });
const end = (entryId: string, reason = 'stopped', actor = doctor) =>
  execute(test.database, endClinicalEntry, { actor, input: { entryId, reason } });
const summary = (patientId: string, actor = doctor) =>
  query(test.database, readClinicalSummary, { actor, input: { patientId } });

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
}, 120_000);
afterAll(() => test.database.close());

describe('the clinical summary', () => {
  it('starts with nothing known, which is not "no allergies"', async () => {
    const id = await patient();
    expect(await summary(id)).toMatchObject({
      allergies: { state: 'not_recorded', entries: [], asked: null },
      medicines: [],
      conditions: [],
      lastVisit: null,
      visits: 0,
    });
    await add(id, 'no_known_allergies');
    expect((await summary(id)).allergies.state).toBe('none_known');
    await add(id, 'allergy', 'Penicillin');
    expect((await summary(id)).allergies.state).toBe('listed');
    await expect(add(id, 'no_known_allergies')).rejects.toThrow('Allergies are listed');
  });

  it('adds to each list, refuses a repeat, and keeps what is taken off', async () => {
    const id = await patient();
    const { id: medicine } = await add(id, 'medicine', 'Metformin 500');
    await add(id, 'condition', 'Type 2 diabetes');
    await expect(add(id, 'medicine', ' metformin  500 ')).rejects.toThrow('already on the list');
    await end(medicine);
    await expect(end(medicine)).rejects.toThrow('already been taken off');
    const { medicines, conditions, ended } = await summary(id);
    expect(medicines).toEqual([]);
    expect(conditions).toMatchObject([{ name: 'Type 2 diabetes' }]);
    expect(ended).toMatchObject([{ name: 'Metformin 500', kind: 'medicine', reason: 'stopped' }]);
    // Taken off, so it may be started again.
    await add(id, 'medicine', 'Metformin 500');
  });

  it('shows the last visit on which the patient was seen', async () => {
    const id = await patient();
    await test.database.withTenant(DEMO_CLINIC_ID, async (tx) => {
      for (const [number, date, status] of [
        [1, '2026-11-02', 'done'],
        [2, '2026-12-05', 'done'],
        [3, '2026-12-20', 'left'],
      ] as const) {
        await tx.execute(sql`insert into queue_entries
          (clinic_id, patient_id, branch_id, membership_id, date, number, status)
          select ${DEMO_CLINIC_ID}, ${id}, b.id, m.id, ${date}, ${900 + number}, ${status}
          from branches b, memberships m limit 1`);
      }
    });
    const result = await summary(id);
    expect(result.visits).toBe(2);
    expect(result.lastVisit).toMatchObject({ date: '2026-12-05' });
    expect(result.lastVisit?.branch).toBeTruthy();
  });

  it('carries the allergies of a merged record, and gives them back when separated', async () => {
    const kept = await patient();
    const other = await patient();
    await add(kept, 'no_known_allergies');
    await add(other, 'allergy', 'Sulfa');
    await execute(test.database, mergePatients, {
      actor: as('doctor'),
      input: { keepId: kept, duplicateId: other },
    });
    for (const id of [kept, other]) {
      expect((await summary(id)).allergies).toMatchObject({
        state: 'listed',
        entries: [{ name: 'Sulfa' }],
      });
    }
    await expect(add(other, 'allergy', 'Latex')).rejects.toThrow();
    await execute(test.database, unmergePatient, {
      actor: as('doctor'),
      input: { patientId: other },
    });
    expect((await summary(kept)).allergies.state).toBe('none_known');
    expect((await summary(other)).allergies.state).toBe('listed');
  });

  it('is for doctors alone, and each reading and change is logged', async () => {
    const id = await patient();
    for (const role of ['owner', 'receptionist', 'pharmacist', 'lab', 'accountant'] as const) {
      await expect(summary(id, as(role))).rejects.toThrow('permission');
      await expect(add(id, 'allergy', 'Dust', as(role))).rejects.toThrow('permission');
    }
    const { id: entry } = await add(id, 'allergy', 'Aspirin');
    await expect(end(entry, 'mistake', as('receptionist'))).rejects.toThrow('permission');
    await end(entry, 'mistake');
    await summary(id);
    const log = (await query(test.database, readAudit, {
      actor: owner,
      input: { entityType: 'clinical_note', entityId: id },
    })) as AuditPage;
    expect(log.entries.map((one) => one.action).sort()).toEqual([
      'clinical_note.read',
      'clinical_note.write',
      'clinical_note.write',
    ]);
    // An owner who is not a doctor sees that it happened, not what was written.
    expect(log.entries.every((one) => one.after === null && one.before === null)).toBe(true);
    const changes = log.entries.filter((one) => one.action === 'clinical_note.write');
    expect(changes.every((one) => one.hidden)).toBe(true);
    expect(log.entries.every((one) => one.entityName?.startsWith('Summary Patient'))).toBe(true);
  });

  it('stays inside its clinic and is never rewritten', async () => {
    const id = await patient();
    const { id: entry } = await add(id, 'allergy', 'Ibuprofen');
    const clinicId = newId();
    await execute(test.database, createClinic, {
      actor: { kind: 'system', clinicId },
      input: {
        name: 'Other Clinic',
        branch: {
          name: 'Main',
          address: '1 Example Road',
          city: 'Pune',
          state: 'Maharashtra',
          pinCode: '411001',
          phone: '5550009920',
        },
        owner: { fullName: 'Other Owner', phone: '5550009921', isDoctor: false },
      },
    });
    const stranger: Actor = { kind: 'staff', clinicId, staffId: newId(), roles: ['doctor'] };
    await expect(summary(id, stranger)).rejects.toThrow('not found');
    await expect(end(entry, 'mistake', stranger)).rejects.toThrow('not found');
    const attempt = (statement: ReturnType<typeof sql>) =>
      test.database.withTenant(DEMO_CLINIC_ID, (tx) => tx.execute(statement));
    await expect(attempt(sql`delete from clinical_entries`)).rejects.toThrow();
    await expect(attempt(sql`update clinical_entries set name = 'x'`)).rejects.toThrow();
  });
});
