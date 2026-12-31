import type { AuditEntry, AuditPage, PatientDetails } from '@clinickel/contracts';
import { newId, type Actor, type StaffRole } from '@clinickel/core';
import { DEMO_CLINIC_ID, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readAudit } from '../audit/queries.ts';
import { createClinic } from '../identity/commands.ts';
import { execute, query } from '../pipeline/command.ts';
import {
  mergePatients,
  registerPatient,
  unmergePatient,
  updatePatient,
  recordOfflineViews,
} from './commands.ts';
import { findExisting, findPatients, PATIENT_SEARCH_LIMIT, readPatient } from './queries.ts';

let test: TestDatabase;

const actor = (roles: StaffRole[], clinicId = DEMO_CLINIC_ID): Actor => ({
  kind: 'staff',
  clinicId,
  staffId: newId(),
  roles,
});
const doctor = actor(['doctor']);

const details = (changes: Partial<PatientDetails> = {}): PatientDetails => ({
  fullName: 'Asha Bhosale',
  phone: '+915550002000',
  sex: 'female',
  dateOfBirth: '1984-03-12',
  dateOfBirthEstimated: false,
  preferredLanguage: 'mr',
  ...changes,
});

const register = async (changes: Partial<PatientDetails> = {}, notDuplicates: string[] = []) => {
  const input = { ...details(changes), notDuplicates };
  return (await execute(test.database, registerPatient, { actor: doctor, input })).patientId;
};
const profile = (patientId: string, who = doctor) =>
  query(test.database, readPatient, { actor: who, input: { patientId } });
const find = async (search: string, who = doctor) =>
  (await query(test.database, findPatients, { actor: who, input: { search } })).patients;
const merge = (keepId: string, duplicateId: string) =>
  execute(test.database, mergePatients, { actor: doctor, input: { keepId, duplicateId } });
const unmerge = (patientId: string) =>
  execute(test.database, unmergePatient, { actor: doctor, input: { patientId } });
const history = async (entityId: string): Promise<AuditPage['entries']> =>
  (
    await query(test.database, readAudit, {
      actor: actor(['owner', 'doctor']),
      input: { entityId },
    })
  ).entries;
const actions = (entries: AuditEntry[]) => entries.map((entry) => entry.action);
const ids = (list: { id: string }[]) => list.map(({ id }) => id).sort();

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
}, 120_000);
afterAll(() => test.database.close());

describe('registering', () => {
  it('records the patient, who registered them and what was entered', async () => {
    const id = await register({ fullName: 'Kiran Gaikwad', phone: '+915550002100' });
    expect((await profile(id)).patient).toEqual({
      id,
      ...details({ fullName: 'Kiran Gaikwad', phone: '+915550002100' }),
      registeredAt: expect.any(String) as string,
    });
    const entries = await history(id);
    expect(actions(entries)).toContain('patient.register');
    expect(entries.find((e) => e.action === 'patient.register')).toMatchObject({
      after: { fullName: 'Kiran Gaikwad', phone: '+915550002100' },
      hidden: false,
    });
  });

  it('keeps a family under one number', async () => {
    const phone = '+915550002200';
    const mother = await register({ fullName: 'Lata Shinde', phone });
    const son = await register({
      fullName: 'Om Shinde',
      phone,
      sex: 'male',
      dateOfBirth: '2016-01-02',
    });
    const read = await profile(son);
    expect(ids(read.family)).toEqual([mother]);
    expect(read.duplicates).toEqual([]);
    expect(ids(await find('55500 02200'))).toEqual([mother, son].sort());
  });

  it('asks before making a second record of one person', async () => {
    const phone = '+915550002300';
    const first = await register({ phone });
    await expect(register({ fullName: 'Aasha Bhosale', phone })).rejects.toMatchObject({
      code: 'conflict',
    });
    const check = await query(test.database, findExisting, {
      actor: doctor,
      input: details({ fullName: 'Aasha Bhosale', phone }),
    });
    expect(check.matches).toMatchObject([{ patient: { id: first }, strength: 'likely' }]);
    expect(ids(check.family)).toEqual([first]);

    // Told it is someone else, it goes ahead.
    const second = await register({ fullName: 'Aasha Bhosale', phone }, [first]);
    expect((await profile(second)).duplicates).toMatchObject([{ patient: { id: first } }]);
  });

  it('registers once when two desks or a retry send it twice', async () => {
    const input = details({ fullName: 'Ravi Kale', sex: 'male', phone: '+915550002400' });
    const idempotencyKey = newId();
    const send = () =>
      execute(test.database, registerPatient, { actor: doctor, input, idempotencyKey });
    expect(await send()).toEqual(await send());
    const [a, b] = await Promise.allSettled([
      register({ fullName: 'Nita Kale', phone: '+915550002401' }),
      register({ fullName: 'Nita Kale', phone: '+915550002401' }),
    ]);
    expect([a.status, b.status].sort()).toEqual(['fulfilled', 'rejected']);
    expect(await find('5550002400')).toHaveLength(1);
  });

  it('refuses a date of birth that cannot be, and an estimate with no date', async () => {
    for (const changes of [
      { dateOfBirth: '2999-01-01' },
      { dateOfBirth: '1700-01-01' },
      { dateOfBirth: null, dateOfBirthEstimated: true },
    ]) {
      await expect(register({ ...changes, phone: '+915550002500' })).rejects.toMatchObject({
        code: 'validation_failed',
      });
    }
  });
});

describe('duplicates', () => {
  it('notices the same name and date of birth on another number', async () => {
    const born = { fullName: 'Tara Sen', dateOfBirth: '1975-07-09' };
    const first = await register({ ...born, phone: '+915550002550' });
    const second = await register({ ...born, phone: '+915550002551' });
    expect((await profile(second)).duplicates).toMatchObject([
      { patient: { id: first }, strength: 'possible' },
    ]);
  });
});

describe('searching', () => {
  it('finds by part of a name or number, and nothing for too little', async () => {
    const id = await register({ fullName: 'Zubin Irani', sex: 'male', phone: '+915550002600' });
    for (const search of ['irani zub', 'ZUBIN', '02600', '+91 55500-02600']) {
      expect(ids(await find(search)), search).toContain(id);
    }
    expect(await find('026')).toEqual([]);
    expect(await find('%%')).toEqual([]);
    expect(await find('__')).toEqual([]);
  });

  it('lists a page and says there are more', async () => {
    const found = await query(test.database, findPatients, {
      actor: doctor,
      input: { search: '55500' },
    });
    expect(found.patients).toHaveLength(PATIENT_SEARCH_LIMIT);
    expect(found.more).toBe(true);
  });

  it('records every patient shown', async () => {
    const id = await register({ fullName: 'Yamini Rao', phone: '+915550002700' });
    await find('Yamini', actor(['receptionist']));
    expect(actions(await history(id))).toContain('patient.search');
  });
});

describe('changing details', () => {
  it('does not undo a change made since the form was opened', async () => {
    const opened = details({ fullName: 'Stale Form', phone: '+915550002810' });
    const id = await register(opened);
    const save = (changes: Partial<typeof opened>) =>
      execute(test.database, updatePatient, {
        actor: doctor,
        input: { patientId: id, ...opened, ...changes, seen: opened },
      });
    await save({ phone: '+915550002811' });
    await save({ fullName: 'Renamed Form' });
    expect((await profile(id)).patient).toMatchObject({
      fullName: 'Renamed Form',
      phone: '+915550002811',
    });
    await expect(save({ phone: '+915550002812' })).rejects.toMatchObject({ code: 'conflict' });
  });

  it('keeps before and after', async () => {
    const id = await register({ fullName: 'Deepa Nair', phone: '+915550002800' });
    const input = {
      patientId: id,
      ...details({ fullName: 'Deepa Menon', phone: '+915550002801' }),
      seen: details({ fullName: 'Deepa Nair', phone: '+915550002800' }),
    };
    await execute(test.database, updatePatient, { actor: doctor, input });
    expect((await profile(id)).patient.fullName).toBe('Deepa Menon');
    expect((await history(id)).find((e) => e.action === 'patient.update')).toMatchObject({
      before: { fullName: 'Deepa Nair', phone: '+915550002800' },
      after: { fullName: 'Deepa Menon', phone: '+915550002801' },
    });
  });
});

describe('records seen with the hub away', () => {
  it('are logged as viewed, with the time the device gives', async () => {
    const id = await register({ fullName: 'Omkar Phadke', phone: '+915550002750' });
    const at = '2026-12-30T09:15:00.000Z';
    const send = (patientId: string) =>
      execute(test.database, recordOfflineViews, {
        actor: doctor,
        input: { views: [{ patientId, at }] },
      });
    await send(id);
    expect(await history(id)).toContainEqual(
      expect.objectContaining({ action: 'patient.read', after: { viewedOfflineAt: at } }),
    );
    await expect(send(newId())).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('merging', () => {
  it('joins two records, is found by either, and can be undone', async () => {
    const keep = await register({ fullName: 'Farhan Shaikh', sex: 'male', phone: '+915550002900' });
    const old = await register({ fullName: 'Farhan S', sex: 'male', phone: '+915550002901' });
    const sibling = await register({
      fullName: 'Sana Shaikh',
      phone: '+915550002901',
      dateOfBirth: '2001-05-05',
    });
    expect((await profile(keep)).duplicates).toEqual([]);

    await merge(keep, old);
    const read = await profile(old);
    expect(read.patient.id).toBe(keep);
    expect(ids(read.merged)).toEqual([old]);
    // Whoever was on the duplicate's number is family too.
    expect(ids(read.family)).toEqual([sibling]);
    expect(ids(await find('Farhan'))).toEqual([keep]);
    expect(ids(await find('5550002901'))).toEqual([keep, sibling].sort());

    const names = (await history(old)).find((e) => e.action === 'patient.merge');
    expect(names).toMatchObject({ before: { mergedInto: null }, after: { mergedInto: keep } });
    expect(actions(await history(keep))).toContain('patient.merge');
    // The log can name the other record in what it shows.
    const shown = await query(test.database, readAudit, {
      actor: actor(['owner', 'doctor']),
      input: { entityId: keep },
    });
    expect(shown.names[old]).toBe('Farhan S');

    await unmerge(old);
    expect((await profile(old)).patient.id).toBe(old);
    expect(ids(await find('Farhan'))).toEqual([keep, old].sort());
    expect(actions(await history(old))).toContain('patient.unmerge');
  });

  it('still warns of a duplicate by a number two merges down', async () => {
    const named = { fullName: 'Jaya Pillai' };
    const first = await register({ ...named, phone: '+915550003100' });
    const second = await register({ ...named, phone: '+915550003101', dateOfBirth: null });
    const third = await register({ ...named, phone: '+915550003102', dateOfBirth: null });
    await merge(second, first);
    await merge(third, second);
    const check = await query(test.database, findExisting, {
      actor: doctor,
      input: details({ ...named, phone: '+915550003100' }),
    });
    expect(check.matches).toMatchObject([{ patient: { id: third }, strength: 'likely' }]);
  });

  it('keeps earlier merges intact through a later one and its undoing', async () => {
    const [a, b, c] = await Promise.all(
      ['Gopal Iyer', 'Harish Iyer', 'Ishaan Iyer'].map((fullName, index) =>
        register({ fullName, sex: 'male', phone: `+91555000300${String(index)}` }),
      ),
    );
    if (!a || !b || !c) throw new Error('not registered');
    await merge(b, a);
    await merge(c, b);
    expect((await profile(a)).patient.id).toBe(c);
    expect(ids(await find('5550003000'))).toEqual([c]);
    await unmerge(b);
    expect((await profile(a)).patient.id).toBe(b);
    expect((await profile(c)).family).toEqual([]);
  });

  it('refuses what would tangle the records', async () => {
    const one = await register({ fullName: 'Jaya Das', phone: '+915550003100' });
    const two = await register({ fullName: 'Kavya Das', phone: '+915550003101' });
    await expect(merge(one, one)).rejects.toMatchObject({ code: 'bad_request' });
    await expect(merge(one, newId())).rejects.toMatchObject({ code: 'not_found' });
    await expect(unmerge(one)).rejects.toMatchObject({ code: 'conflict' });
    await merge(one, two);
    await expect(merge(two, one)).rejects.toMatchObject({ code: 'conflict' });
    await expect(merge(one, two)).rejects.toMatchObject({ code: 'conflict' });
    const input = { patientId: two, ...details(), seen: details() };
    await expect(
      execute(test.database, updatePatient, { actor: doctor, input }),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('is not for the desk', async () => {
    await expect(
      execute(test.database, mergePatients, {
        actor: actor(['receptionist']),
        input: { keepId: newId(), duplicateId: newId() },
      }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('another clinic', () => {
  it('cannot find, read or merge these patients', async () => {
    const mine = await register({ fullName: 'Meher Contractor', phone: '+915550003200' });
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
          phone: '5550000001',
        },
        owner: { fullName: 'Other Owner', phone: '5550000999', isDoctor: false },
      },
    });
    const them = actor(['doctor'], clinicId);
    expect(await find('Meher', them)).toEqual([]);
    expect(await find('5550003200', them)).toEqual([]);
    await expect(profile(mine, them)).rejects.toMatchObject({ code: 'not_found' });
    const check = await query(test.database, findExisting, {
      actor: them,
      input: details({ fullName: 'Meher Contractor', phone: '+915550003200' }),
    });
    expect(check).toEqual({ family: [], matches: [] });
    const theirs = (
      await execute(test.database, registerPatient, {
        actor: them,
        input: details({ fullName: 'Meher Contractor', phone: '+915550003200' }),
      })
    ).patientId;
    await expect(
      execute(test.database, mergePatients, {
        actor: them,
        input: { keepId: theirs, duplicateId: mine },
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });
});
