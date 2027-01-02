import type { BillLineInput, SaveServiceInput } from '@clinickel/contracts';
import {
  billSeries,
  dateOfBirthFromAge,
  financialYear,
  gstinCheckCharacter,
  newId,
  todayInIndia,
  type Actor,
} from '@clinickel/core';
import {
  bills,
  DEMO_CLINIC_ID,
  listBranches,
  listMemberships,
  seedDemoClinic,
} from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readAudit } from '../audit/queries.ts';
import { registerPatient } from '../patients/commands.ts';
import { execute, query } from '../pipeline/command.ts';
import { issueBill, saveService, setGstin } from './commands.ts';
import { readDayBills, readPatientBills, readPriceList } from './queries.ts';

let test: TestDatabase;
let owner: Actor & { kind: 'staff' };
let desk: Actor & { kind: 'staff' };
let branchId: string;
const today = todayInIndia(new Date());
const first14 = '27AAAAA0000A1Z';
const gstin = first14 + gstinCheckCharacter(first14);

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
  const members = await test.database.withTenant(DEMO_CLINIC_ID, listMemberships);
  const staff = (role: 'owner' | 'receptionist') => {
    const member = members.find((one) => one.roles.includes(role));
    if (!member) throw new Error(`The demo clinic has no ${role}`);
    return {
      kind: 'staff' as const,
      clinicId: DEMO_CLINIC_ID,
      staffId: member.id,
      roles: [role],
    };
  };
  owner = staff('owner');
  desk = staff('receptionist');
  const [branch] = await test.database.withTenant(DEMO_CLINIC_ID, listBranches);
  branchId = branch?.id ?? '';
}, 120_000);
afterAll(() => test.database.close());

let numbers = 9000;
async function patient() {
  numbers += 1;
  const input = {
    fullName: `Billed Patient ${String(numbers)}`,
    phone: `+91555000${String(numbers)}`,
    sex: 'female' as const,
    dateOfBirth: dateOfBirthFromAge(40, today),
    dateOfBirthEstimated: false,
    preferredLanguage: 'en' as const,
  };
  return (await execute(test.database, registerPatient, { actor: desk, input })).patientId;
}

async function service(changes: Partial<SaveServiceInput> = {}, actor: Actor = owner) {
  const input = {
    name: `Item ${newId().slice(-8)}`,
    kind: 'procedure' as const,
    pricePaise: 118_000,
    gstRate: 18 as const,
    taxCode: '9993',
    active: true,
    ...changes,
  };
  const { serviceId } = await execute(test.database, saveService, {
    actor,
    input,
    idempotencyKey: newId(),
  });
  return { ...input, serviceId };
}

const line = (item: { serviceId: string; pricePaise: number }): BillLineInput => ({
  kind: 'service',
  serviceId: item.serviceId,
  quantity: 1,
  pricePaise: item.pricePaise,
});
const issue = (
  patientId: string,
  lines: BillLineInput[],
  { point = 'H' as 'H' | 'C', key = newId(), actor = desk as Actor } = {},
) =>
  execute(test.database, issueBill(point), {
    actor,
    input: { patientId, branchId, lines },
    idempotencyKey: key,
  });
const billsOfPatient = async (patientId: string) =>
  (await query(test.database, readPatientBills, { actor: desk, input: { patientId } })).bills;
const register = (value: string | null) =>
  execute(test.database, setGstin, {
    actor: owner,
    input: { branchId, gstin: value },
    idempotencyKey: newId(),
  });

describe('billing', () => {
  it('charges no GST until the branch has a GSTIN, then takes it from within the price', async () => {
    const id = await patient();
    const item = await service();
    await register(null);
    await issue(id, [line(item)]);
    expect((await billsOfPatient(id))[0]).toMatchObject({
      document: 'bill',
      totalPaise: 118_000,
      cgstPaise: 0,
      sheet: { gstin: null },
    });

    await register(gstin);
    const exempt = await service({ gstRate: null, pricePaise: 50_000 });
    await issue(id, [line(item), line(exempt)]);
    expect((await billsOfPatient(id))[0]).toMatchObject({
      document: 'invoice-cum-bill-of-supply',
      totalPaise: 168_000,
      taxablePaise: 150_000,
      cgstPaise: 9_000,
      sgstPaise: 9_000,
      sheet: { gstin },
    });
    await expect(register(`${first14}0`)).rejects.toMatchObject({ code: 'validation_failed' });
  });

  it('bills a doctor’s fee from setup as exempt', async () => {
    const id = await patient();
    const prices = await query(test.database, readPriceList, { actor: desk, input: {} });
    const doctor = prices.consultations[0];
    if (!doctor) throw new Error('No doctor has a fee');
    await issue(id, [
      {
        kind: 'consultation',
        doctorId: doctor.doctorId,
        followUp: true,
        quantity: 1,
        pricePaise: doctor.followUpFeePaise,
      },
    ]);
    expect((await billsOfPatient(id))[0]?.lines[0]).toMatchObject({
      description: `Follow-up consultation, ${doctor.name}`,
      taxCode: '999312',
      gstRate: null,
    });
  });

  it('numbers without gaps, apart for hub and cloud, and once for a resent request', async () => {
    const id = await patient();
    const item = await service();
    const key = newId();
    const start = await issue(id, [line(item)], { key });
    expect(await issue(id, [line(item)], { key })).toEqual(start);
    // Several counters at once.
    const rest = await Promise.all(Array.from({ length: 5 }, () => issue(id, [line(item)])));
    const sequence = (number: string) => Number(number.slice(-5));
    expect(rest.map((one) => sequence(one.number)).sort((a, b) => a - b)).toEqual(
      [1, 2, 3, 4, 5].map((step) => sequence(start.number) + step),
    );
    const cloud = await issue(id, [line(item)], { point: 'C' });
    expect(cloud.number).toBe(`${billSeries(branchId, 'C')}/${financialYear(today)}-00001`);
    expect(await billsOfPatient(id)).toHaveLength(7);
  });

  it('refuses a price that has changed, and an item withdrawn', async () => {
    const id = await patient();
    const item = await service();
    await expect(issue(id, [line({ ...item, pricePaise: 100 })])).rejects.toMatchObject({
      code: 'conflict',
    });
    const { serviceId, ...kept } = item;
    await execute(test.database, saveService, {
      actor: owner,
      input: { serviceId, ...kept, active: false },
      idempotencyKey: newId(),
    });
    await expect(issue(id, [line(item)])).rejects.toMatchObject({ code: 'conflict' });
    expect(await billsOfPatient(id)).toEqual([]);
  });

  it('keeps names on the price list apart, and prices to the owner', async () => {
    await service({ name: 'Dressing once' });
    await expect(service({ name: 'dressing ONCE' })).rejects.toMatchObject({ code: 'conflict' });
    await expect(service({}, desk)).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('cannot be changed once issued, and is logged against the patient', async () => {
    const id = await patient();
    const { number } = await issue(id, [line(await service())]);
    await expect(
      test.database.withTenant(DEMO_CLINIC_ID, (tx) => tx.update(bills).set({ totalPaise: 0 })),
    ).rejects.toThrow();
    await expect(
      test.database.withTenant(DEMO_CLINIC_ID, (tx) => tx.delete(bills)),
    ).rejects.toThrow();

    const day = await query(test.database, readDayBills, { actor: desk, input: {} });
    expect(day.bills.map((one) => one.number)).toContain(number);
    const log = await query(test.database, readAudit, {
      actor: owner,
      input: { entityId: id },
    });
    expect(log.entries.map((entry) => entry.action)).toEqual(
      expect.arrayContaining(['bill.issue', 'bill.read']),
    );
  });
});
