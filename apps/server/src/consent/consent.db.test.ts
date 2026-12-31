import type { AuditPage, PatientDetails } from '@clinickel/contracts';
import {
  dateOfBirthFromAge,
  newId,
  NOTICE_VERSION,
  todayInIndia,
  type Actor,
} from '@clinickel/core';
import { consentEvents, DEMO_CLINIC_ID, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readAudit } from '../audit/queries.ts';
import { createClinic } from '../identity/commands.ts';
import { mergePatients, registerPatient, unmergePatient } from '../patients/commands.ts';
import { execute, query } from '../pipeline/command.ts';
import { recordConsent, withdrawConsent } from './commands.ts';
import { readConsent } from './queries.ts';

let test: TestDatabase;

const doctor: Actor = {
  kind: 'staff',
  clinicId: DEMO_CLINIC_ID,
  staffId: newId(),
  roles: ['owner', 'doctor'],
};

let numbers = 3000;
async function patient(age: number | null, changes: Partial<PatientDetails> = {}) {
  numbers += 1;
  const input = {
    fullName: `Consent Patient ${String(numbers)}`,
    phone: `+91555000${String(numbers)}`,
    sex: 'female' as const,
    dateOfBirth: age === null ? null : dateOfBirthFromAge(age, todayInIndia(new Date())),
    dateOfBirthEstimated: false,
    preferredLanguage: 'mr' as const,
    ...changes,
  };
  return (await execute(test.database, registerPatient, { actor: doctor, input })).patientId;
}

const told = { language: 'mr', method: 'verbal' as const, guardian: null };
const parent = { name: 'Sunita Pawar', relation: 'mother' as const };
const give = (patientId: string, changes: object = {}, idempotencyKey?: string) =>
  execute(test.database, recordConsent, {
    actor: doctor,
    input: {
      patientId,
      purpose: 'messages',
      ...told,
      noticeLanguage: 'en',
      noticeVersion: NOTICE_VERSION,
      ...changes,
    },
    ...(idempotencyKey && { idempotencyKey }),
  });
const stop = (patientId: string, changes: object = {}) =>
  execute(test.database, withdrawConsent, {
    actor: doctor,
    input: { patientId, purpose: 'messages', ...told, ...changes },
  });
const overview = (patientId: string, actor = doctor) =>
  query(test.database, readConsent, { actor, input: { patientId } });
const messages = async (patientId: string) =>
  (await overview(patientId)).purposes.find((one) => one.purpose === 'messages')?.state;

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
}, 120_000);
afterAll(() => test.database.close());

describe('consent', () => {
  it('is not recorded until it is, and keeps what was agreed and withdrawn', async () => {
    const id = await patient(40);
    expect(await messages(id)).toBe('not_recorded');
    await give(id);
    expect(await messages(id)).toBe('given');
    await stop(id, { language: 'hi' });
    const { history, purposes } = await overview(id);
    expect(purposes.find((one) => one.purpose === 'care')?.state).toBe('not_recorded');
    expect(history).toMatchObject([
      { decision: 'withdrawn', language: 'hi', notice: null },
      {
        decision: 'given',
        language: 'mr',
        notice: { language: 'en', version: NOTICE_VERSION },
        method: 'verbal',
        guardian: null,
      },
    ]);
  });

  it('cannot be withdrawn when it was never given', async () => {
    const id = await patient(40);
    await expect(stop(id)).rejects.toMatchObject({ code: 'conflict' });
  });

  it('refuses wording that has since been replaced', async () => {
    const id = await patient(40);
    await expect(give(id, { noticeVersion: NOTICE_VERSION + 1 })).rejects.toMatchObject({
      code: 'conflict',
    });
    expect(await messages(id)).toBe('not_recorded');
  });

  it('is saved once however often a device sends it', async () => {
    const id = await patient(40);
    const key = newId();
    await give(id, {}, key);
    await give(id, {}, key);
    expect((await overview(id)).history).toHaveLength(1);
  });

  it('takes a parent or guardian for a child', async () => {
    const id = await patient(9);
    await expect(give(id)).rejects.toMatchObject({ code: 'validation_failed' });
    await give(id, { guardian: parent });
    await expect(stop(id)).rejects.toMatchObject({ code: 'validation_failed' });
    const { age, history } = await overview(id);
    expect(age).toBe('minor');
    expect(history).toMatchObject([{ guardian: parent }]);
  });

  it('lets no parent decide for an adult', async () => {
    const id = await patient(30);
    await expect(give(id, { guardian: parent })).rejects.toMatchObject({
      code: 'validation_failed',
    });
    await give(id, { guardian: { name: 'Ramesh Pawar', relation: 'legal_guardian' } });
    expect(await messages(id)).toBe('given');
  });

  it('needs an age', async () => {
    const id = await patient(null);
    await expect(give(id)).rejects.toMatchObject({ code: 'validation_failed' });
  });

  it('follows the person across a merge and its undoing', async () => {
    const kept = await patient(40);
    const second = await patient(40);
    await give(kept);
    await give(second);
    await stop(second);
    await execute(test.database, mergePatients, {
      actor: doctor,
      input: { keepId: kept, duplicateId: second },
    });
    expect(await messages(kept)).toBe('withdrawn');
    // Asking for the merged record answers for the person.
    expect(await messages(second)).toBe('withdrawn');
    await expect(give(second)).rejects.toMatchObject({ code: 'conflict' });
    await execute(test.database, unmergePatient, { actor: doctor, input: { patientId: second } });
    expect(await messages(kept)).toBe('given');
    expect(await messages(second)).toBe('withdrawn');
  });

  it('is in the activity log, with the patient named', async () => {
    const id = await patient(40, { fullName: 'Logged Person' });
    await give(id);
    await overview(id);
    const { entries }: AuditPage = await query(test.database, readAudit, {
      actor: doctor,
      input: { entityId: id },
    });
    expect(entries.find((entry) => entry.action === 'consent.record')).toMatchObject({
      entityName: 'Logged Person',
      after: { purpose: 'messages', decision: 'given' },
    });
    expect(entries.map((entry) => entry.action)).toContain('consent.read');
  });

  it('cannot be changed or removed by the application', async () => {
    const id = await patient(40);
    await give(id);
    const attempt = (statement: ReturnType<typeof sql>) =>
      test.database.withTenant(DEMO_CLINIC_ID, (tx) => tx.execute(statement));
    await expect(attempt(sql`delete from consent_events`)).rejects.toThrow();
    await expect(attempt(sql`update consent_events set decision = 'withdrawn'`)).rejects.toThrow();
  });

  it('is invisible to another clinic', async () => {
    const id = await patient(40);
    await give(id);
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
          phone: '5550009910',
        },
        owner: { fullName: 'Other Owner', phone: '5550009911', isDoctor: false },
      },
    });
    const stranger: Actor = { kind: 'staff', clinicId, staffId: newId(), roles: ['doctor'] };
    await expect(overview(id, stranger)).rejects.toMatchObject({ code: 'not_found' });
    const theirs = await test.database.withTenant(clinicId, (tx) =>
      tx.select().from(consentEvents),
    );
    expect(theirs).toEqual([]);
  });
});
