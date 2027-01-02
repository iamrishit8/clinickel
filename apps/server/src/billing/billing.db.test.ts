import type { BillLineInput, PaymentPartInput, SaveServiceInput } from '@clinickel/contracts';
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
  paymentChecks,
  payments,
  seedDemoClinic,
} from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readAudit } from '../audit/queries.ts';
import { registerPatient } from '../patients/commands.ts';
import { execute, query } from '../pipeline/command.ts';
import { createUpiSimulator, type UpiGateway } from '@clinickel/adapters';
import {
  checkPayment,
  issueBill,
  saveService,
  setGstin,
  setUpiId,
  takePayment,
} from './commands.ts';
import {
  readDayBills,
  readPatientBills,
  readPriceList,
  readUpiQr,
  readUpiStatus,
} from './queries.ts';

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

const pay = (
  patientId: string,
  parts: PaymentPartInput[],
  {
    billId = undefined as string | undefined,
    fromAdvancePaise = 0,
    upi = gateway,
    key = newId(),
  } = {},
) =>
  execute(test.database, takePayment(upi), {
    actor: desk,
    input: { patientId, branchId, ...(billId && { billId }), parts, fromAdvancePaise },
    idempotencyKey: key,
  });
const gateway = createUpiSimulator({ payAfterMs: 0 });
const account = (patientId: string) =>
  query(test.database, readPatientBills, { actor: desk, input: { patientId } });
const cash = (amountPaise: number): PaymentPartInput => ({ method: 'cash', amountPaise });

async function billed(pricePaise = 100_000) {
  const id = await patient();
  const { billId } = await issue(id, [line(await service({ pricePaise, gstRate: null }))]);
  return { id, billId };
}

describe('payments', () => {
  it('takes a split payment once, and refuses more than is due', async () => {
    const { id, billId } = await billed();
    const key = newId();
    const parts: PaymentPartInput[] = [
      cash(30_000),
      { method: 'card', amountPaise: 20_000, reference: 'SLIP-1' },
    ];
    await pay(id, parts, { billId, key });
    await pay(id, parts, { billId, key });
    expect((await account(id)).bills[0]?.standing).toMatchObject({
      paidPaise: 50_000,
      duePaise: 50_000,
    });
    await expect(pay(id, [cash(50_001)], { billId })).rejects.toMatchObject({ code: 'conflict' });
    await expect(pay(id, [], { billId })).rejects.toMatchObject({ code: 'validation_failed' });
    await expect(
      pay(id, [{ method: 'card', amountPaise: 100, reference: '4111 1111 1111 1111' }], { billId }),
    ).rejects.toMatchObject({ code: 'validation_failed' });
    // Another person's bill.
    await expect(pay(await patient(), [cash(100)], { billId })).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('holds an advance and uses no more than is held', async () => {
    const { id, billId } = await billed();
    await pay(id, [cash(40_000)]);
    expect((await account(id)).advanceHeldPaise).toBe(40_000);
    await expect(pay(id, [], { billId, fromAdvancePaise: 40_001 })).rejects.toMatchObject({
      code: 'conflict',
    });
    await pay(id, [cash(60_000)], { billId, fromAdvancePaise: 40_000 });
    const after = await account(id);
    expect(after.advanceHeldPaise).toBe(0);
    expect(after.bills[0]?.standing).toMatchObject({ duePaise: 0, advanceUsedPaise: 40_000 });
  });

  it('marks UPI to verify unless the gateway saw that amount arrive', async () => {
    await execute(test.database, setUpiId, {
      actor: owner,
      input: { branchId, upiId: 'clinic@example' },
      idempotencyKey: newId(),
    });
    const code = (upi: UpiGateway | undefined, amountPaise: number) =>
      query(test.database, readUpiQr(upi), { actor: desk, input: { branchId, amountPaise } });

    const first = await billed();
    const made = await code(gateway, 10_000);
    expect(made).toMatchObject({ confirms: true });
    expect(made.link).toContain('am=100.00');
    expect(
      await query(test.database, readUpiStatus(gateway), {
        actor: desk,
        input: { upiRequest: made.upiRequest, amountPaise: 10_000 },
      }),
    ).toEqual({ status: 'paid' });
    const upiPart = (amountPaise: number, upiRequest?: string): PaymentPartInput => ({
      method: 'upi',
      amountPaise,
      ...(upiRequest && { upiRequest }),
    });
    await pay(first.id, [upiPart(10_000, made.upiRequest)], { billId: first.billId });
    // The same money cannot pay twice.
    await expect(
      pay(first.id, [upiPart(10_000, made.upiRequest)], { billId: first.billId }),
    ).rejects.toMatchObject({ code: 'conflict' });
    // A code for another amount, no code, and a gateway that is away: nothing is confirmed.
    const other = await code(gateway, 5_000);
    await pay(first.id, [upiPart(6_000, other.upiRequest)], { billId: first.billId });
    await pay(first.id, [upiPart(1_000)], { billId: first.billId });
    const away: UpiGateway = {
      create: () => Promise.reject(new Error('offline')),
      check: () => Promise.reject(new Error('offline')),
    };
    const offline = await code(away, 2_000);
    expect(offline).toMatchObject({ confirms: false });
    expect(offline.link).toContain('pa=clinic@example');
    await pay(first.id, [upiPart(2_000, offline.upiRequest)], {
      billId: first.billId,
      upi: away,
    });
    const [bill] = (await account(first.id)).bills;
    expect(bill?.payments.map((one) => one.state)).toEqual([
      'received',
      'to-verify',
      'to-verify',
      'to-verify',
    ]);
    expect(bill?.standing).toMatchObject({ paidPaise: 19_000, toVerifyPaise: 9_000 });
  });

  it('stops counting money found not to have arrived, once, by a check that cannot be changed', async () => {
    const { id, billId } = await billed();
    const { paymentIds } = await pay(id, [{ method: 'upi', amountPaise: 100_000 }], { billId });
    const paymentId = paymentIds[0] ?? '';
    const day = () => query(test.database, readDayBills, { actor: desk, input: {} });
    const before = await day();
    expect(before.toVerify.map((one) => one.id)).toContain(paymentId);
    const check = (received: boolean) =>
      execute(test.database, checkPayment, {
        actor: desk,
        input: { paymentId, received },
        idempotencyKey: newId(),
      });
    await check(false);
    await expect(check(true)).rejects.toMatchObject({ code: 'conflict' });
    const after = await day();
    expect(after.toVerify.map((one) => one.id)).not.toContain(paymentId);
    expect(before.collected.upi - after.collected.upi).toBe(100_000);
    expect((await account(id)).bills[0]?.standing).toMatchObject({ duePaise: 100_000 });
    for (const table of [payments, paymentChecks]) {
      await expect(
        test.database.withTenant(DEMO_CLINIC_ID, (tx) => tx.delete(table)),
      ).rejects.toThrow();
    }
  });

  it('balances however bills, payments and advances are mixed', async () => {
    const id = await patient();
    const item = await service({ pricePaise: 7_300, gstRate: null });
    let seed = 41;
    const random = (below: number) => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % below;
    };
    let takenIn = 0;
    const bills: string[] = [];
    for (let step = 0; step < 40; step += 1) {
      const billId = bills[random(bills.length + 1)];
      const amount = 1 + random(9_000);
      if (step % 5 === 0) {
        bills.push((await issue(id, [line(item)])).billId);
        continue;
      }
      const fromAdvance = billId && random(2) ? random(5_000) : 0;
      const money = random(3) ? amount : 0;
      // Refusals are part of the mix: nothing may be half-recorded.
      await pay(id, money ? [cash(money)] : [], {
        ...(billId && { billId }),
        fromAdvancePaise: fromAdvance,
      }).then(
        () => (takenIn += money),
        () => undefined,
      );
    }
    const end = await account(id);
    const paid = end.bills.reduce((sum, bill) => sum + bill.standing.paidPaise, 0);
    expect(paid + end.advanceHeldPaise).toBe(takenIn);
    expect(end.advanceHeldPaise).toBeGreaterThanOrEqual(0);
    for (const bill of end.bills) {
      expect(bill.standing.paidPaise + bill.standing.duePaise).toBe(bill.totalPaise);
      expect(bill.standing.overpaidPaise).toBe(0);
    }
  });
});
