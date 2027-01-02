import type { AuditPage, CertificateContent } from '@clinickel/contracts';
import { dateOfBirthFromAge, newId, todayInIndia, type Actor } from '@clinickel/core';
import { DEMO_CLINIC_ID, listMemberships, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readAudit } from '../audit/queries.ts';
import { registerPatient } from '../patients/commands.ts';
import { execute, query } from '../pipeline/command.ts';
import { cancelCertificate, issueCertificate } from './commands.ts';
import { readCertificates, verifyCertificate } from './queries.ts';

let test: TestDatabase;
let doctor: Actor & { kind: 'staff' };
let owner: Actor;
const today = todayInIndia(new Date());
const system: Actor = { kind: 'system', clinicId: DEMO_CLINIC_ID };

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
  const members = await test.database.withTenant(DEMO_CLINIC_ID, listMemberships);
  const staff = (role: 'doctor' | 'owner') => {
    const member = members.find((one) => one.roles.includes(role));
    if (!member) throw new Error(`The demo clinic has no ${role}`);
    return {
      kind: 'staff' as const,
      clinicId: DEMO_CLINIC_ID,
      staffId: member.id,
      roles: [role],
    };
  };
  doctor = staff('doctor');
  owner = staff('owner');
}, 120_000);
afterAll(() => test.database.close());

let numbers = 8000;
async function patient() {
  numbers += 1;
  const input = {
    fullName: `Certified Patient ${String(numbers)}`,
    phone: `+91555000${String(numbers)}`,
    sex: 'male' as const,
    dateOfBirth: dateOfBirthFromAge(34, today),
    dateOfBirthEstimated: false,
    preferredLanguage: 'en' as const,
  };
  return (await execute(test.database, registerPatient, { actor: doctor, input })).patientId;
}

const rest: CertificateContent = {
  kind: 'medical',
  illness: 'Typhoid fever',
  restFrom: today,
  restTo: today,
  remarks: '',
};

const issue = (patientId: string, content: CertificateContent = rest, actor: Actor = doctor) =>
  execute(test.database, issueCertificate, {
    actor,
    input: { patientId, content },
    idempotencyKey: newId(),
  });
const read = async (patientId: string) =>
  (await query(test.database, readCertificates, { actor: doctor, input: { patientId } }))
    .certificates;
const verify = (code: string, clinicId = DEMO_CLINIC_ID) =>
  query(test.database, verifyCertificate, {
    actor: { kind: 'system', clinicId },
    input: { clinicId, code },
  });

describe('certificates', () => {
  it('keeps what was issued, with the letterhead and an unguessable code', async () => {
    const id = await patient();
    await issue(id);
    const [one] = await read(id);
    expect(one?.content).toEqual(rest);
    expect(one?.date).toBe(today);
    expect(one?.sheet.doctor.registrationNumber).toBeTruthy();
    expect(one?.code).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(one?.cancelled).toBeNull();
    await issue(id);
    const codes = (await read(id)).map((each) => each.code);
    expect(new Set(codes).size).toBe(2);
  });

  it('is a doctor’s alone', async () => {
    const id = await patient();
    await expect(issue(id, rest, owner)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(issue(id, rest, system)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      query(test.database, readCertificates, { actor: owner, input: { patientId: id } }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('refuses dates that cannot be certified', async () => {
    const id = await patient();
    await expect(issue(id, { ...rest, restFrom: '2020-01-01' })).rejects.toMatchObject({
      code: 'validation_failed',
    });
    expect(await read(id)).toEqual([]);
  });

  it('tells whoever has the code what is on the paper, and not the illness', async () => {
    const id = await patient();
    await issue(id);
    const code = (await read(id))[0]?.code ?? '';
    const answer = await verify(code);
    expect(answer).toMatchObject({
      kind: 'medical',
      date: today,
      restFrom: today,
      restTo: today,
      patientName: `Certified Patient ${String(numbers)}`,
      cancelledOn: null,
    });
    expect(JSON.stringify(answer)).not.toContain('Typhoid');
  });

  it('says nothing about a referral’s reason', async () => {
    const id = await patient();
    await issue(id, {
      kind: 'referral',
      to: 'Dr. Rao, cardiologist',
      urgent: true,
      reason: 'Chest pain on walking',
      history: 'Smoker',
      remarks: '',
    });
    const answer = await verify((await read(id))[0]?.code ?? '');
    expect(JSON.stringify(answer)).not.toMatch(/Chest pain|Smoker|Rao/);
  });

  it('knows no other code, and no code under another clinic', async () => {
    const id = await patient();
    await issue(id);
    const code = (await read(id))[0]?.code ?? '';
    await expect(verify('a'.repeat(22))).rejects.toMatchObject({ code: 'not_found' });
    await expect(verify(code, newId())).rejects.toMatchObject({ code: 'not_found' });
  });

  it('is cancelled once, stays on record and says so when checked', async () => {
    const id = await patient();
    await issue(id);
    const [one] = await read(id);
    const cancel = (reason: string) =>
      execute(test.database, cancelCertificate, {
        actor: doctor,
        input: { certificateId: one?.id ?? '', reason },
        idempotencyKey: newId(),
      });
    await cancel('Wrong dates');
    await cancel('Again');
    const [after] = await read(id);
    expect(after?.content).toEqual(rest);
    expect(after?.cancelled?.reason).toBe('Wrong dates');
    expect((await verify(one?.code ?? '')).cancelledOn).toBe(today);
  });

  it('logs issue and check against the patient, with the words only for a doctor', async () => {
    const id = await patient();
    await issue(id);
    await verify((await read(id))[0]?.code ?? '');
    const log = (actor: Actor) =>
      query(test.database, readAudit, { actor, input: { entityId: id } }) as Promise<AuditPage>;
    const seen = (await log(owner)).entries.filter((one) => one.entityType === 'certificate');
    expect(seen.map((one) => one.action)).toEqual(
      expect.arrayContaining(['certificate.issue', 'certificate.read', 'certificate.verify']),
    );
    expect(JSON.stringify(seen)).not.toContain('Typhoid');
  });
});
