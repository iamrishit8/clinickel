import { newId, type Actor } from '@clinickel/core';
import { DEMO_CLINIC_ID, listBranches, listMemberships, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import type { RecordExpenseInput, StrikeExpenseInput } from '@clinickel/contracts';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { execute, query } from '../pipeline/command.ts';
import { countCash, openCash, readCash } from './cash.ts';
import { payExpense, readExpenses, recordExpense, saveVendor, strikeExpense } from './expenses.ts';

let test: TestDatabase;
let owner: Actor & { kind: 'staff' };
let desk: Actor & { kind: 'staff' };
let branchId: string;

const DAY = 86_400_000;
const start = Date.parse('2027-03-01T05:00:00Z');
const at = (day: number, minutes = 0) => vi.setSystemTime(start + day * DAY + minutes * 60_000);

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
  const members = await test.database.withTenant(DEMO_CLINIC_ID, listMemberships);
  const staff = (role: 'owner' | 'receptionist') => {
    const member = members.find((one) => one.roles.includes(role));
    if (!member) throw new Error(`The demo clinic has no ${role}`);
    return { kind: 'staff' as const, clinicId: DEMO_CLINIC_ID, staffId: member.id, roles: [role] };
  };
  owner = staff('owner');
  desk = staff('receptionist');
  const [branch] = await test.database.withTenant(DEMO_CLINIC_ID, listBranches);
  branchId = branch?.id ?? '';
  vi.useFakeTimers({ toFake: ['Date'], now: start });
}, 120_000);
afterAll(() => {
  vi.useRealTimers();
  return test.database.close();
});

const vendor = async (name: string, gstin: string | null = null, vendorId?: string) =>
  (
    await execute(test.database, saveVendor, {
      actor: owner,
      idempotencyKey: newId(),
      input: { vendorId, name, phone: null, gstin, active: true },
    })
  ).vendorId;
const spend = async (
  actor: Actor,
  amountPaise: number,
  more: Partial<RecordExpenseInput> = {},
  key = newId(),
) =>
  (
    await execute(test.database, recordExpense, {
      actor,
      idempotencyKey: key,
      input: {
        branchId,
        category: 'supplies',
        description: 'Things bought',
        amountPaise,
        gstPaise: 0,
        ...more,
      },
    })
  ).expenseId;
const cashOf = (amountPaise: number) => ({
  payment: { method: 'cash' as const, amountPaise },
});
const pay = (expenseId: string, method: 'cash' | 'bank', amountPaise: number, paidOn?: string) =>
  execute(test.database, payExpense, {
    actor: owner,
    idempotencyKey: newId(),
    input: { branchId, expenseId, method, amountPaise, paidOn },
  });
const strike = (kind: StrikeExpenseInput['kind'], id: string) =>
  execute(test.database, strikeExpense, {
    actor: owner,
    idempotencyKey: newId(),
    input: { kind, id, reason: 'Entered by mistake' },
  });
const book = () => query(test.database, readExpenses, { actor: owner, input: {} });
const entry = async (id: string) => {
  const found = (await book()).expenses.find((one) => one.id === id);
  if (!found) throw new Error('No expense');
  return found;
};
const drawer = async () => {
  const day = await query(test.database, readCash, { actor: owner, input: {} });
  const [first] = day.drawers;
  if (!first) throw new Error('No drawer');
  return first;
};

describe('expenses and vendor payments', () => {
  it('owes a vendor what is not yet paid, and refuses paying too much', async () => {
    at(0);
    const vendorId = await vendor('Test Supplier');
    await expect(vendor('test supplier')).rejects.toMatchObject({ code: 'conflict' });
    await expect(vendor('Bad number', '27AAPFU0939F1ZZ')).rejects.toMatchObject({
      code: 'validation_failed',
    });
    const id = await spend(owner, 100_000, { vendorId, billNumber: 'A-1', gstPaise: 5_000 });
    await expect(spend(owner, 100_000, { vendorId, billNumber: 'a-1' })).rejects.toMatchObject({
      code: 'conflict',
    });
    await pay(id, 'bank', 40_000, '2027-02-27');
    await expect(pay(id, 'bank', 60_001)).rejects.toMatchObject({ code: 'conflict' });
    await expect(pay(id, 'bank', 1_000, '2027-03-02')).rejects.toMatchObject({
      code: 'validation_failed',
    });
    await expect(pay(id, 'cash', 1_000, '2027-02-27')).rejects.toMatchObject({
      code: 'validation_failed',
    });
    expect(await entry(id)).toMatchObject({ paidPaise: 40_000, duePaise: 60_000 });
    expect((await book()).vendors).toMatchObject([{ id: vendorId, duePaise: 60_000 }]);
    // Money cannot be owed to nobody.
    await expect(spend(owner, 100)).rejects.toMatchObject({ code: 'validation_failed' });
  });

  it('lets the desk record petty cash once, and nothing else', async () => {
    at(0, 5);
    await expect(spend(desk, 100)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      spend(desk, 100, { payment: { method: 'bank', amountPaise: 100 } }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await execute(test.database, openCash, {
      actor: desk,
      idempotencyKey: newId(),
      input: { branchId, openingPaise: 50_000 },
    });
    await expect(spend(desk, 60_000, cashOf(60_000))).rejects.toMatchObject({ code: 'conflict' });
    const key = newId();
    await spend(desk, 12_000, cashOf(12_000), key);
    await spend(desk, 12_000, cashOf(12_000), key);
    expect(await drawer()).toMatchObject({
      paidOutPaise: 12_000,
      expectedPaise: 38_000,
      paidOut: [{ amountPaise: 12_000, description: 'Things bought' }],
    });
  });

  it('shows on a counted day that a payment was struck off, and carries cash paid out', async () => {
    at(0, 10);
    await execute(test.database, countCash, {
      actor: desk,
      idempotencyKey: newId(),
      input: { branchId, countedPaise: 38_000, expectedPaise: 38_000 },
    });
    at(0, 11);
    const id = await spend(desk, 8_000, cashOf(8_000));
    expect(await drawer()).toMatchObject({ expectedPaise: 30_000, changedSinceCount: true });

    at(1);
    expect(await drawer()).toMatchObject({ carriedPaise: 30_000 });
    const paymentId = (await entry(id)).payments[0]?.id ?? '';
    await expect(strike('expense', id)).rejects.toMatchObject({ code: 'conflict' });
    await strike('payment', paymentId);
    await expect(strike('payment', paymentId)).rejects.toMatchObject({ code: 'conflict' });
    await strike('expense', id);
    expect(await entry(id)).toMatchObject({ paidPaise: 0, duePaise: 0, struck: {} });
    await expect(pay(id, 'bank', 100)).rejects.toMatchObject({ code: 'conflict' });
    // Struck off, so the money is taken to be in the drawer still.
    expect(await drawer()).toMatchObject({ carriedPaise: 38_000 });
  });
});
