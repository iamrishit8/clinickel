import { dateOfBirthFromAge, newId, todayInIndia, type Actor } from '@clinickel/core';
import { DEMO_CLINIC_ID, listBranches, listMemberships, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerPatient } from '../patients/commands.ts';
import { execute, query } from '../pipeline/command.ts';
import { countCash, openCash, readCash } from './cash.ts';
import { refundMoney, strikePayment, takePayment } from './commands.ts';

let test: TestDatabase;
let owner: Actor & { kind: 'staff' };
let desk: Actor & { kind: 'staff' };
let branchId: string;
let patientId: string;

const DAY = 86_400_000;
const start = Date.parse('2027-03-01T05:00:00Z');
/** Moves the clock to a time on the nth day. */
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
  patientId = (
    await execute(test.database, registerPatient, {
      actor: desk,
      input: {
        fullName: 'Cash Patient',
        phone: '+915550009999',
        sex: 'female',
        dateOfBirth: dateOfBirthFromAge(40, todayInIndia(new Date())),
        dateOfBirthEstimated: false,
        preferredLanguage: 'en',
      },
    })
  ).patientId;
}, 120_000);
afterAll(() => {
  vi.useRealTimers();
  return test.database.close();
});

const advance = (method: 'cash' | 'card', amountPaise: number) =>
  execute(test.database, takePayment(undefined), {
    actor: desk,
    idempotencyKey: newId(),
    input: { patientId, branchId, parts: [{ method, amountPaise }], fromAdvancePaise: 0 },
  });
const refund = (amountPaise: number) =>
  execute(test.database, refundMoney, {
    actor: desk,
    idempotencyKey: newId(),
    input: { patientId, branchId, method: 'cash', amountPaise, reason: 'Asked for it back' },
  });
const open = (openingPaise: number, reason?: string) =>
  execute(test.database, openCash, {
    actor: desk,
    idempotencyKey: newId(),
    input: { branchId, openingPaise, reason },
  });
const count = (countedPaise: number, expectedPaise: number, reason?: string, key = newId()) =>
  execute(test.database, countCash, {
    actor: desk,
    idempotencyKey: key,
    input: { branchId, countedPaise, expectedPaise, reason },
  });
async function cash(date?: string) {
  const day = await query(test.database, readCash, { actor: owner, input: { date } });
  const [drawer] = day.drawers;
  if (!drawer) throw new Error('No drawer');
  return { ...drawer, earlier: day.earlier };
}

describe('daily cash matching', () => {
  it('expects the opening and the day’s cash, and no other way of paying', async () => {
    at(0);
    await expect(count(0, 0)).rejects.toMatchObject({ code: 'conflict' });
    expect(await cash()).toMatchObject({ carriedPaise: null, expectedPaise: null });
    // The first opening has nothing to differ from.
    await open(100_000);
    await advance('cash', 50_000);
    await advance('card', 70_000);
    await refund(10_000);
    expect(await cash()).toMatchObject({
      receivedPaise: 50_000,
      returnedPaise: 10_000,
      expectedPaise: 140_000,
      counts: [],
    });
  });

  it('records a difference only with its reason, and keeps every count', async () => {
    at(0, 10);
    await expect(count(139_000, 140_000)).rejects.toMatchObject({ code: 'validation_failed' });
    await expect(count(139_000, 100_000, 'Stale')).rejects.toMatchObject({ code: 'conflict' });
    const key = newId();
    await count(139_000, 140_000, 'A note is missing', key);
    await count(139_000, 140_000, 'A note is missing', key);
    at(0, 11);
    await count(140_000, 140_000, 'Not kept where it matches');
    const drawer = await cash();
    expect(drawer.counts).toMatchObject([
      { countedPaise: 140_000, differencePaise: 0, reason: null },
      { countedPaise: 139_000, differencePaise: -1_000, reason: 'A note is missing' },
    ]);
    expect(drawer.changedSinceCount).toBe(false);
  });

  it('shows that money moved after the count, and carries it to the next opening', async () => {
    at(0, 20);
    await advance('cash', 5_000);
    expect(await cash()).toMatchObject({ expectedPaise: 145_000, changedSinceCount: true });

    // A day nobody counted, then the next.
    at(1);
    await advance('cash', 2_000);
    at(2);
    expect(await cash()).toMatchObject({ carriedPaise: 147_000 });
    await expect(open(100_000)).rejects.toMatchObject({ code: 'validation_failed' });
    await open(100_000, 'Taken to the bank');
    const today = await cash();
    expect(today.opening).toMatchObject({ carriedPaise: 147_000, reason: 'Taken to the bank' });
    expect(today.earlier).toMatchObject([{ date: '2027-03-01', countedPaise: 140_000 }]);
  });

  it('shows on a closed day that an entry was struck off afterwards', async () => {
    at(3);
    // The day before was opened and never counted, so that opening is what was left.
    expect(await cash()).toMatchObject({ carriedPaise: 100_000 });
    await open(100_000);
    const { paymentIds } = await advance('cash', 30_000);
    await count(130_000, 130_000);
    at(4);
    await execute(test.database, strikePayment, {
      actor: owner,
      idempotencyKey: newId(),
      input: { paymentId: paymentIds[0] ?? '', reason: 'Never taken' },
    });
    expect(await cash('2027-03-04')).toMatchObject({
      expectedPaise: 100_000,
      changedSinceCount: true,
      counts: [{ expectedPaise: 130_000, differencePaise: 0 }],
    });
  });
});
