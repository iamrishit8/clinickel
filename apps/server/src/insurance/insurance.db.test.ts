import type { ClaimStatus, SavePolicyInput } from '@clinickel/contracts';
import { newId, type Actor } from '@clinickel/core';
import {
  DEMO_CLINIC_ID,
  searchAudit,
  listBranches,
  listMemberships,
  patients,
  seedDemoClinic,
} from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type * as z from 'zod';
import { cancelBill, issueBill, takePayment, saveService } from '../billing/commands.ts';
import { issueCertificate } from '../certificates/commands.ts';
import { registerPatient } from '../patients/commands.ts';
import { execute, query, type Command, type Json } from '../pipeline/command.ts';
import { prepareClaim, releaseToClaim, savePolicy, setClaimStatus } from './commands.ts';
import {
  readClaimPack,
  readOpenClaims,
  readPatientInsurance,
  readReleaseChoices,
} from './queries.ts';

type Staff = Actor & { kind: 'staff' };
let test: TestDatabase;
let owner: Staff;
let desk: Staff;
let doctor: Staff;
let accountant: Staff;
let branchId: string;
let patientId: string;
let policyId: string;
let serviceId: string;

const run = <Schema extends z.ZodType, Result extends Json>(
  command: Command<Schema, Result>,
  actor: Staff,
  input: z.input<Schema>,
  idempotencyKey = newId(),
) => execute(test.database, command, { actor, idempotencyKey, input });

const policy = (changes: Partial<SavePolicyInput> = {}): SavePolicyInput => ({
  patientId,
  insurer: 'Example General Insurance',
  tpa: null,
  policyNumber: 'EX/2026/0042',
  memberId: null,
  holderName: 'Invented Holder',
  relation: 'self',
  employer: null,
  validFrom: null,
  validTo: null,
  active: true,
  ...changes,
});
const bill = async () =>
  (
    await run(issueBill('H'), desk, {
      patientId,
      branchId,
      lines: [{ kind: 'service', serviceId, quantity: 1, pricePaise: 20_000 }],
    })
  ).billId;
const read = (actor: Staff = desk) =>
  query(test.database, readPatientInsurance, { actor, input: { patientId } });
const prepare = async (billIds: string[]) =>
  (await run(prepareClaim, desk, { patientId, policyId, billIds })).claimId;
const move = (claimId: string, seen: ClaimStatus, status: ClaimStatus, more = {}) =>
  run(setClaimStatus, accountant, { claimId, seen, status, ...more });
const pack = (claimId: string, actor: Staff = desk) =>
  query(test.database, readClaimPack, { actor, input: { claimId } });

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
  const members = await test.database.withTenant(DEMO_CLINIC_ID, listMemberships);
  const staff = (role: 'owner' | 'receptionist' | 'doctor' | 'accountant'): Staff => {
    const member =
      members.find((one) => one.roles.includes(role) && one.roles.length === 1) ??
      members.find((one) => one.roles.includes(role));
    if (!member) throw new Error(`The demo clinic has no ${role}`);
    return { kind: 'staff', clinicId: DEMO_CLINIC_ID, staffId: member.id, roles: [role] };
  };
  owner = staff('owner');
  desk = staff('receptionist');
  doctor = staff('doctor');
  accountant = staff('accountant');
  const [branch] = await test.database.withTenant(DEMO_CLINIC_ID, listBranches);
  branchId = branch?.id ?? '';
  patientId = (
    await run(registerPatient, desk, {
      fullName: 'Claimant Example',
      phone: '+915550009999',
      sex: 'female',
      dateOfBirth: '1988-03-04',
      dateOfBirthEstimated: false,
      preferredLanguage: 'en',
    })
  ).patientId;
  serviceId = (
    await run(saveService, owner, {
      name: 'Claimable dressing',
      kind: 'procedure',
      pricePaise: 20_000,
      gstRate: null,
      taxCode: '999312',
      active: true,
    })
  ).serviceId;
  policyId = (await run(savePolicy, desk, policy())).policyId;
}, 120_000);
afterAll(() => test.database.close());

describe('insurance claims', () => {
  it('prepares a claim once, and holds its bills', async () => {
    const billId = await bill();
    expect((await read()).claimable.map((one) => one.id)).toContain(billId);
    const key = newId();
    const input = { patientId, policyId, billIds: [billId] };
    const first = await run(prepareClaim, desk, input, key);
    expect(await run(prepareClaim, desk, input, key)).toEqual(first);

    const shown = await read();
    expect(shown.claimable.map((one) => one.id)).not.toContain(billId);
    expect(shown.claims).toMatchObject([
      { claimedPaise: 20_000, status: 'prepared', bills: [{ cover: 'not_checked' }] },
    ]);
    await expect(prepare([billId])).rejects.toMatchObject({ code: 'conflict' });
  });

  it('follows its statuses, and asks for the amount and the reason', async () => {
    const billId = await bill();
    const claimId = await prepare([billId]);
    await expect(move(claimId, 'prepared', 'paid')).rejects.toMatchObject({ code: 'conflict' });
    await move(claimId, 'prepared', 'submitted', { reference: 'CLM-1' });
    await expect(move(claimId, 'prepared', 'submitted')).rejects.toMatchObject({
      code: 'conflict',
    });
    await expect(move(claimId, 'submitted', 'approved')).rejects.toMatchObject({
      code: 'validation_failed',
    });
    await expect(
      move(claimId, 'submitted', 'approved', { amountPaise: 20_001 }),
    ).rejects.toMatchObject({ code: 'validation_failed' });
    await expect(move(claimId, 'submitted', 'rejected')).rejects.toMatchObject({
      code: 'validation_failed',
    });
    await move(claimId, 'submitted', 'rejected', { note: 'Papers were unclear' });

    // Refused, so the bill may go on another claim; then the old one cannot take it back.
    const second = await prepare([billId]);
    await expect(
      move(claimId, 'rejected', 'submitted', { note: 'Appeal sent' }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await move(second, 'prepared', 'withdrawn');
    await move(claimId, 'rejected', 'submitted', { note: 'Appeal sent' });
    const claim = (await read()).claims.find((one) => one.id === claimId);
    expect(claim?.history.map((one) => one.status)).toEqual([
      'prepared',
      'submitted',
      'rejected',
      'submitted',
    ]);
    const open = await query(test.database, readOpenClaims, { actor: accountant, input: {} });
    expect(open.claims.map((one) => one.id)).toContain(claimId);
    expect(open.claims.map((one) => one.id)).not.toContain(second);
  });

  it('prints what a doctor released, and nothing cancelled since', async () => {
    const claimId = await prepare([await bill()]);
    const certificate = await run(issueCertificate, doctor, {
      patientId,
      content: {
        kind: 'fitness',
        purpose: 'Return to work',
        fitFrom: '2027-01-02',
        findings: '',
        remarks: '',
      },
    });
    const { certificateId } = certificate;

    const before = await pack(claimId);
    expect(before).toMatchObject({ diagnosis: null, certificates: [], doctor: null });
    const release = {
      claimId,
      diagnosis: 'Invented sprain',
      prescriptionIds: [],
      certificateIds: [certificateId],
    };
    await expect(run(releaseToClaim, desk, release)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      run(releaseToClaim, doctor, { ...release, certificateIds: [newId()] }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await run(releaseToClaim, doctor, release);

    const after = await pack(claimId);
    expect(after).toMatchObject({ diagnosis: 'Invented sprain', leftOut: 0 });
    expect(after.certificates.map((one) => one.id)).toEqual([certificateId]);
    expect(after.bills).toHaveLength(1);
    const choices = await query(test.database, readReleaseChoices, {
      actor: doctor,
      input: { claimId },
    });
    expect(choices.certificates.find((one) => one.id === certificateId)?.chosen).toBe(true);

    // The books see where a claim stands, and neither the diagnosis nor the papers.
    const claim = (await read(accountant)).claims.find((one) => one.id === claimId);
    expect(claim?.release).toMatchObject({ diagnosis: null, certificates: 1 });
    await expect(pack(claimId, accountant)).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('counts advance used on a bill once in what was paid', async () => {
    const billId = await bill();
    const take = (more: object) =>
      run(takePayment(undefined), desk, {
        patientId,
        branchId,
        parts: [],
        fromAdvancePaise: 0,
        ...more,
      });
    await take({ parts: [{ method: 'cash', amountPaise: 5_000 }] });
    await take({ billId, fromAdvancePaise: 5_000 });
    const claimId = await prepare([billId]);
    expect((await pack(claimId)).bills).toMatchObject([{ totalPaise: 20_000, paidPaise: 5_000 }]);
  });

  it('will not print a cancelled bill', async () => {
    const billId = await bill();
    const claimId = await prepare([billId]);
    await run(cancelBill('H'), owner, { billId, reason: 'Raised by mistake' });
    await expect(pack(claimId)).rejects.toMatchObject({ code: 'conflict' });
    await expect(prepare([billId])).rejects.toMatchObject({ code: 'conflict' });
  });

  it('keeps a patient to their own bills and policies', async () => {
    const other = (
      await test.database.withTenant(DEMO_CLINIC_ID, (tx) => tx.select().from(patients))
    ).find((one) => one.id !== patientId);
    await expect(
      run(prepareClaim, desk, { patientId: other?.id ?? '', policyId, billIds: [await bill()] }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      run(savePolicy, desk, policy({ validFrom: '2027-01-02', validTo: '2027-01-01' })),
    ).rejects.toMatchObject({ code: 'validation_failed' });
    await expect(run(savePolicy, accountant, policy())).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('is audited, and another clinic sees none of it', async () => {
    const entries = await test.database.withTenant(DEMO_CLINIC_ID, (tx) =>
      searchAudit(tx, {}, 200),
    );
    const actions = new Set(entries.map((one) => one.action));
    for (const action of ['policy.save', 'claim.prepare', 'claim.update', 'claim.release']) {
      expect(actions).toContain(action);
    }
    const elsewhere = await test.database.withTenant(newId(), async (tx) => {
      const { rows } = (await tx.execute(
        'select (select count(*) from claims) + (select count(*) from claim_events) + (select count(*) from claim_releases) + (select count(*) from insurance_policies) as n' as never,
      )) as unknown as { rows: { n: string }[] };
      return rows[0]?.n;
    });
    expect(Number(elsewhere)).toBe(0);
  });
});
