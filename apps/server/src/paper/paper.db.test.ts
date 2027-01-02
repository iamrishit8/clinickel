import type { AuditPage, KeepPage } from '@clinickel/contracts';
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
import { mergePatients, registerPatient } from '../patients/commands.ts';
import { execute, query } from '../pipeline/command.ts';
import { keepPage, listPages, readPage } from './pages.ts';
import { referenceFor } from '../prescribing/reference.ts';

let test: TestDatabase;

const as = (...roles: StaffRole[]): Actor => ({
  kind: 'staff',
  clinicId: DEMO_CLINIC_ID,
  staffId: newId(),
  roles,
});
const doctor = as('doctor');
const today = todayInIndia(new Date());
const daysAway = (days: number) => todayInIndia(new Date(Date.now() + days * 86_400_000));

let numbers = 7000;
async function patient() {
  numbers += 1;
  const input = {
    fullName: `Paper Patient ${String(numbers)}`,
    phone: `+91555000${String(numbers)}`,
    sex: 'male' as const,
    dateOfBirth: dateOfBirthFromAge(30, today),
    dateOfBirthEstimated: false,
    preferredLanguage: 'en' as const,
  };
  return (await execute(test.database, registerPatient, { actor: doctor, input })).patientId;
}

const photo = (patientId: string, over: Partial<KeepPage> = {}): KeepPage => ({
  patientId,
  date: today,
  image: '/9j/AAAA',
  width: 900,
  height: 1200,
  edges: 'found',
  sharpness: 'blurred',
  glare: 'none',
  ...over,
});
const keep = (input: KeepPage, actor = doctor, idempotencyKey?: string) =>
  execute(test.database, keepPage, {
    actor,
    input,
    ...(idempotencyKey && { idempotencyKey }),
  });
const list = async (patientId: string, actor = doctor) =>
  (
    await query(
      test.database,
      listPages(() => undefined, referenceFor(undefined)),
      { actor, input: { patientId } },
    )
  ).pages;
const show = (id: string | undefined, actor = doctor) =>
  query(test.database, readPage, { actor, input: { id } });

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
}, 120_000);
afterAll(() => test.database.close());

describe('photos of paper', () => {
  it('are kept once, with what the device found, and shown again', async () => {
    const id = await patient();
    const key = newId();
    await keep(photo(id), doctor, key);
    await keep(photo(id), doctor, key);
    const pages = await list(id);
    expect(pages).toMatchObject([
      { date: today, width: 900, height: 1200, sharpness: 'blurred', glare: 'none' },
    ]);
    expect(await show(pages[0]?.id)).toEqual({ image: '/9j/AAAA' });
  });

  it('are logged without the picture, on keeping and on looking', async () => {
    const id = await patient();
    await keep(photo(id));
    const [page] = await list(id);
    await show(page?.id);
    const log = (await query(test.database, readAudit, {
      actor: as('owner', 'doctor'),
      input: { entityType: 'paper_page', entityId: id },
    })) as AuditPage;
    expect(log.entries.map((one) => one.action).sort()).toEqual([
      'clinical_note.read',
      'clinical_note.read',
      'clinical_note.write',
    ]);
    expect(log.entries.find((one) => one.action === 'clinical_note.write')?.after).toEqual({
      date: today,
      edges: 'found',
      sharpness: 'blurred',
      glare: 'none',
    });
    expect(JSON.stringify(log)).not.toContain('/9j/');
  });

  it('are taken however long they waited, but not from the future', async () => {
    const id = await patient();
    await keep(photo(id, { date: daysAway(-40) }));
    await expect(keep(photo(id, { date: daysAway(3) }))).rejects.toThrow('date');
    await expect(keep(photo(id, { image: '<svg/>' }))).rejects.toThrow();
  });

  it('follow a merged record', async () => {
    const [kept, other] = [await patient(), await patient()];
    await keep(photo(other));
    await execute(test.database, mergePatients, {
      actor: doctor,
      input: { keepId: kept, duplicateId: other },
    });
    await keep(photo(other));
    expect(await list(kept)).toHaveLength(2);
  });

  it('are for doctors alone and stay in their clinic', async () => {
    const id = await patient();
    await keep(photo(id));
    const [page] = await list(id);
    for (const role of ['owner', 'receptionist', 'pharmacist', 'lab', 'accountant'] as const) {
      await expect(keep(photo(id), as(role))).rejects.toThrow('permission');
      await expect(list(id, as(role))).rejects.toThrow('permission');
      await expect(show(page?.id, as(role))).rejects.toThrow('permission');
    }
    const stranger: Actor = {
      kind: 'staff',
      clinicId: newId(),
      staffId: newId(),
      roles: ['doctor'],
    };
    await expect(keep(photo(id), stranger)).rejects.toThrow('not found');
    await expect(list(id, stranger)).rejects.toThrow('not found');
    await expect(show(page?.id, stranger)).rejects.toThrow('not found');
  });
});
