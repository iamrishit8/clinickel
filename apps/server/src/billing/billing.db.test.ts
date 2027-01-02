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
  creditNotes,
  DEMO_CLINIC_ID,
  listBranches,
  listMemberships,
  paymentChecks,
  payments,
  refunds,
  seedDemoClinic,
} from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readAudit } from '../audit/queries.ts';
import { registerPatient } from '../patients/commands.ts';
import { execute, query } from '../pipeline/command.ts';
import { createUpiSimulator, type UpiGateway } from '@clinickel/adapters';
import {
  cancelBill,
  checkPayment,
  issueBill,
  refundMoney,
  strikePayment,
  saveService,
  setGstin,
  setUpiId,
  takePayment,
} from './commands.ts';
import {
  askDiscount,
  decideDiscount,
  issueApprovedBill,
  readDiscountRequests,
  readDiscountsWaiting,
  setDiscountLimit,
} from './discounts.ts';
import {
  readDayBills,
  readDues,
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
    let givenBack = 0;
    let struck = 0;
    const taken: { id: string; amount: number }[] = [];
    const bills: string[] = [];
    for (let step = 0; step < 40; step += 1) {
      const billId = bills[random(bills.length + 1)];
      const amount = 1 + random(9_000);
      if (step % 5 === 0) {
        bills.push((await issue(id, [line(item)])).billId);
        continue;
      }
      // Refusals are part of the mix: nothing may be half-recorded.
      const ignore = () => undefined;
      if (step % 7 === 3 && billId) {
        await cancel(billId).then(ignore, ignore);
      } else if (step % 7 === 5) {
        await refund(id, amount).then(() => (givenBack += amount), ignore);
      } else if (step % 11 === 4 && taken.length > 0) {
        const [one] = taken.splice(random(taken.length), 1);
        if (one) await strike(one.id).then(() => (struck += one.amount), ignore);
      } else {
        const fromAdvance = billId && random(2) ? random(5_000) : 0;
        const money = random(3) ? amount : 0;
        await pay(id, money ? [cash(money)] : [], {
          ...(billId && { billId }),
          fromAdvancePaise: fromAdvance,
        }).then(({ paymentIds }) => {
          takenIn += money;
          if (paymentIds[0]) taken.push({ id: paymentIds[0], amount: money });
        }, ignore);
      }
    }
    const end = await account(id);
    const onBills = end.bills.reduce(
      (sum, { standing }) => sum + standing.paidPaise - standing.overpaidPaise,
      0,
    );
    expect(onBills + end.advanceHeldPaise).toBe(takenIn - struck - givenBack);
    expect(end.advanceHeldPaise).toBeGreaterThanOrEqual(0);
    // The mix did reach each kind of entry.
    for (const amount of [givenBack, struck]) expect(amount).toBeGreaterThan(0);
    expect(end.bills.some((bill) => bill.creditNote)).toBe(true);
    for (const { standing, totalPaise, creditNote } of end.bills) {
      expect(standing.paidPaise - standing.overpaidPaise + standing.duePaise).toBe(
        creditNote ? 0 : totalPaise,
      );
      if (creditNote) expect(standing.duePaise).toBe(0);
    }
    // The dues list adds up as the bills do.
    const owing = (await dues()).bills.filter((bill) =>
      end.bills.some((one) => one.id === bill.id),
    );
    expect(owing.map((bill) => bill.id).sort()).toEqual(
      end.bills
        .filter((bill) => bill.standing.duePaise > 0)
        .map((bill) => bill.id)
        .sort(),
    );
  });
});

const cancel = (billId: string, { actor = owner as Actor, point = 'H' as 'H' | 'C' } = {}) =>
  execute(test.database, cancelBill(point), {
    actor,
    input: { billId, reason: 'Wrong item' },
    idempotencyKey: newId(),
  });
const refund = (patientId: string, amountPaise: number, { actor = desk as Actor } = {}) =>
  execute(test.database, refundMoney, {
    actor,
    input: { patientId, branchId, method: 'cash', amountPaise, reason: 'Money returned' },
    idempotencyKey: newId(),
  });
const strike = (paymentId: string, { actor = owner as Actor } = {}) =>
  execute(test.database, strikePayment, {
    actor,
    input: { paymentId, reason: 'Typed twice' },
    idempotencyKey: newId(),
  });
const dues = () => query(test.database, readDues, { actor: desk, input: {} });

describe('credit notes, refunds and dues', () => {
  it('cancels a bill once, by its own numbered note, and holds what was paid', async () => {
    const { id, billId } = await billed();
    await pay(id, [cash(40_000)]);
    await pay(id, [cash(30_000)], { billId, fromAdvancePaise: 10_000 });
    await expect(cancel(billId, { actor: desk })).rejects.toMatchObject({ code: 'forbidden' });
    const note = await cancel(billId);
    expect(note.number).toMatch(new RegExp(`^${billSeries(branchId, 'H')}N/`));
    expect(note.heldPaise).toBe(40_000);
    await expect(cancel(billId)).rejects.toMatchObject({ code: 'conflict' });
    await expect(pay(id, [cash(100)], { billId })).rejects.toMatchObject({ code: 'conflict' });

    const after = await account(id);
    // 30,000 paid on the bill and the whole advance of 40,000.
    expect(after.advanceHeldPaise).toBe(70_000);
    expect(after.bills[0]).toMatchObject({
      totalPaise: 100_000,
      creditNote: { number: note.number, reason: 'Wrong item' },
      standing: { duePaise: 0, overpaidPaise: 40_000 },
    });
    expect((await dues()).bills.map((bill) => bill.id)).not.toContain(billId);
    await expect(
      test.database.withTenant(DEMO_CLINIC_ID, (tx) => tx.delete(creditNotes)),
    ).rejects.toThrow();
  });

  it('gives back no more than is held and seen to arrive', async () => {
    const { id, billId } = await billed();
    await pay(id, [cash(60_000), { method: 'upi', amountPaise: 40_000 }], { billId });
    await expect(refund(id, 1)).rejects.toMatchObject({ code: 'conflict' });
    await cancel(billId);
    // The UPI money has not been seen to arrive.
    expect(await account(id)).toMatchObject({
      advanceHeldPaise: 100_000,
      refundablePaise: 60_000,
    });
    await expect(refund(id, 60_001)).rejects.toMatchObject({ code: 'conflict' });
    const before = await query(test.database, readDayBills, { actor: desk, input: {} });
    await refund(id, 60_000);
    const after = await account(id);
    expect(after).toMatchObject({ advanceHeldPaise: 40_000, refundablePaise: 0 });
    expect(after.refunds).toMatchObject([{ amountPaise: 60_000, reason: 'Money returned' }]);
    const day = await query(test.database, readDayBills, { actor: desk, input: {} });
    expect(day.refunds.length).toBe(before.refunds.length + 1);
    await expect(
      test.database.withTenant(DEMO_CLINIC_ID, (tx) => tx.delete(refunds)),
    ).rejects.toThrow();
  });

  it('strikes off a wrong entry, but not money already used or given back', async () => {
    const { id, billId } = await billed();
    const wrong = await pay(id, [cash(100_000)], { billId });
    const paymentId = wrong.paymentIds[0] ?? '';
    await expect(strike(paymentId, { actor: desk })).rejects.toMatchObject({ code: 'forbidden' });
    await strike(paymentId);
    await expect(strike(paymentId)).rejects.toMatchObject({ code: 'conflict' });
    const [bill] = (await account(id)).bills;
    expect(bill?.payments).toMatchObject([
      { state: 'struck-off', struckReason: 'Typed twice', mayStrike: false },
    ]);
    expect(bill?.standing).toMatchObject({ paidPaise: 0, duePaise: 100_000 });

    const advance = await pay(id, [cash(5_000)]);
    await refund(id, 5_000);
    await expect(strike(advance.paymentIds[0] ?? '')).rejects.toMatchObject({ code: 'conflict' });
    expect((await account(id)).advances[0]).toMatchObject({ state: 'received' });
  });

  it('lists the bills with money still to pay, with their total', async () => {
    const before = await dues();
    const { id, billId } = await billed();
    await pay(id, [cash(25_000)], { billId });
    const after = await dues();
    expect(after.count).toBe(before.count + 1);
    expect(after.totalDuePaise).toBe(before.totalDuePaise + 75_000);
    await pay(id, [cash(75_000)], { billId });
    expect((await dues()).count).toBe(before.count);
  });
});

describe('discounts', () => {
  const run = <Input, Result>(
    command: Parameters<typeof execute>[1],
    actor: Actor,
    input: Input,
    key = newId(),
  ) => execute(test.database, command, { actor, input, idempotencyKey: key }) as Promise<Result>;
  const limit = (maxPercent: number, actor: Actor = owner) =>
    run(setDiscountLimit, actor, { role: 'receptionist', maxPercent });

  async function wanted(paise: number) {
    const patientId = await patient();
    const item = await service({ pricePaise: 100_000, gstRate: null });
    const bill = {
      patientId,
      branchId,
      lines: [line(item)],
      discount: { paise, reason: 'Senior citizen' },
    };
    return { patientId, item, bill };
  }
  const ask = (bill: object, actor: Actor = desk) =>
    run<object, { requestId: string }>(askDiscount, actor, bill);
  const decide = (requestId: string, approve: boolean, actor: Actor = owner) =>
    run(decideDiscount, actor, { requestId, approve });
  const billIt = (requestId: string, key = newId()) =>
    run<object, { number: string }>(issueApprovedBill('H'), desk, { requestId }, key);
  const requestOf = async (requestId: string) =>
    (await query(test.database, readDiscountRequests, { actor: desk, input: {} })).requests.find(
      (one) => one.id === requestId,
    );

  it('lets a role give only its own limit, set by the owner, and the owner any', async () => {
    const { patientId, bill } = await wanted(10_000);
    await limit(0);
    await expect(run(issueBill('H'), desk, bill)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(limit(50, desk)).rejects.toMatchObject({ code: 'forbidden' });
    await limit(10);
    await run(issueBill('H'), desk, bill);
    expect((await billsOfPatient(patientId))[0]).toMatchObject({
      totalPaise: 90_000,
      discountPaise: 10_000,
      discountReason: 'Senior citizen',
      discountApprovedBy: null,
      lines: [{ unitPricePaise: 100_000, discountPaise: 10_000, amountPaise: 90_000 }],
    });
    const over = { ...bill, discount: { ...bill.discount, paise: 10_001 } };
    await expect(run(issueBill('H'), desk, over)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(ask(bill)).rejects.toMatchObject({ code: 'conflict' });
    const all = { ...bill, discount: { ...bill.discount, paise: 100_000 } };
    await run(issueBill('H'), owner, all);
    const tooMuch = { ...bill, discount: { ...bill.discount, paise: 100_001 } };
    await expect(run(issueBill('H'), owner, tooMuch)).rejects.toMatchObject({
      code: 'validation_failed',
    });
  });

  it('bills a larger one once, exactly as the owner approved it', async () => {
    await limit(10);
    const { patientId, bill } = await wanted(40_000);
    const { requestId } = await ask(bill);
    await expect(billIt(requestId)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(decide(requestId, true, desk)).rejects.toMatchObject({ code: 'forbidden' });
    await decide(requestId, true);
    await expect(decide(requestId, false)).rejects.toMatchObject({ code: 'conflict' });
    expect(await requestOf(requestId)).toMatchObject({ state: 'approved', grossPaise: 100_000 });

    const key = newId();
    const { number } = await billIt(requestId, key);
    expect(await billIt(requestId, key)).toMatchObject({ number });
    await expect(billIt(requestId)).rejects.toMatchObject({ code: 'conflict' });
    const [issued, ...rest] = await billsOfPatient(patientId);
    expect(rest).toEqual([]);
    expect(issued).toMatchObject({ number, totalPaise: 60_000, discountPaise: 40_000 });
    expect(issued?.discountApprovedBy).toBeTruthy();
    expect(await requestOf(requestId)).toMatchObject({ state: 'billed', billNumber: number });
    const counts = await query(test.database, readDiscountsWaiting, { actor: desk, input: {} });
    expect(counts.billed).toBeGreaterThan(0);

    const log = await query(test.database, readAudit, { actor: owner, input: {} });
    const actions = log.entries.map((entry) => entry.action);
    expect(actions).toEqual(
      expect.arrayContaining(['discount.ask', 'discount.decide', 'discount.limit']),
    );
  });

  it('bills nothing on a refusal, a changed price or an earlier day', async () => {
    await limit(0);
    const refused = await ask((await wanted(5_000)).bill);
    await decide(refused.requestId, false);
    await expect(billIt(refused.requestId)).rejects.toMatchObject({ code: 'forbidden' });

    const { item, bill } = await wanted(5_000);
    const changed = await ask(bill);
    await decide(changed.requestId, true);
    await service({ ...item, pricePaise: 200_000 });
    await expect(billIt(changed.requestId)).rejects.toMatchObject({ code: 'conflict' });

    const old = await ask((await wanted(5_000)).bill);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 2 * 86_400_000 });
    try {
      await expect(decide(old.requestId, true)).rejects.toMatchObject({ code: 'conflict' });
    } finally {
      vi.useRealTimers();
    }
  });
});
