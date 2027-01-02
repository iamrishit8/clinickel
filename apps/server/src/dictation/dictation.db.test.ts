import { createDemoTranscriber, TranscriberError, type Transcriber } from '@clinickel/adapters';
import { dateOfBirthFromAge, newId, todayInIndia, type Actor } from '@clinickel/core';
import { DEMO_CLINIC_ID, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readAudit } from '../audit/queries.ts';
import { registerPatient } from '../patients/commands.ts';
import { execute, query } from '../pipeline/command.ts';
import { dictationState, transcribeClip } from './clips.ts';

let test: TestDatabase;
let patientId: string;
const doctor: Actor = {
  kind: 'staff',
  clinicId: DEMO_CLINIC_ID,
  staffId: newId(),
  roles: ['doctor'],
};
const clip = () => ({ patientId, type: 'audio/webm', audio: 'AQID' });
const send = (transcriber: Transcriber | undefined, actor = doctor, input: unknown = clip()) =>
  transcribeClip(test.database, transcriber, { actor, input });

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
  const input = {
    fullName: 'Dictation Patient',
    phone: '+915550007900',
    sex: 'female',
    dateOfBirth: dateOfBirthFromAge(30, todayInIndia(new Date())),
    dateOfBirthEstimated: false,
    preferredLanguage: 'en',
  };
  patientId = (await execute(test.database, registerPatient, { actor: doctor, input })).patientId;
}, 120_000);
afterAll(() => test.database.close());

describe('dictation', () => {
  it('writes a recording out and records that it was sent, without its words', async () => {
    const heard = await send(createDemoTranscriber());
    expect(heard.demonstration).toBe(true);
    expect(heard.text).toContain('viral fever');
    const log = await query(test.database, readAudit, {
      actor: { ...doctor, roles: ['owner'] },
      input: { entityId: patientId },
    });
    expect(log.entries.some((entry) => entry.action === 'dictation.send')).toBe(true);
    expect(JSON.stringify(log)).not.toContain('viral fever');
    expect(JSON.stringify(log)).not.toContain('AQID');
  });

  it('is for doctors, and only about a patient of this clinic', async () => {
    const desk: Actor = { ...doctor, roles: ['receptionist'] };
    await expect(send(createDemoTranscriber(), desk)).rejects.toMatchObject({ code: 'forbidden' });
    const other: Actor = { ...doctor, clinicId: newId() };
    await expect(send(createDemoTranscriber(), other)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('says so when the service is away or not set up, and refuses what is not a recording', async () => {
    const away: Transcriber = {
      model: 'away',
      demonstration: false,
      transcribe: () => Promise.reject(new TranscriberError('unreachable')),
    };
    await expect(send(away)).rejects.toMatchObject({ code: 'unavailable' });
    await expect(send(undefined)).rejects.toMatchObject({ code: 'conflict' });
    await expect(send(away, doctor, { ...clip(), type: 'text/plain' })).rejects.toMatchObject({
      code: 'validation_failed',
    });
    const state = async (transcriber?: Transcriber, actor = doctor) =>
      (await query(test.database, dictationState(transcriber), { actor, input: {} })).state;
    expect(await state()).toBe('not_set_up');
    expect(await state(away)).toBe('ready');
    expect(await state(createDemoTranscriber())).toBe('demonstration');
    // The simulator is never offered to a real clinic.
    expect(await state(createDemoTranscriber(), { ...doctor, clinicId: newId() })).toBe(
      'not_set_up',
    );
  });
});
