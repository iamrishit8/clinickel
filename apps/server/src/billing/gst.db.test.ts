import type { BookFileKind, GstReport } from '@clinickel/contracts';
import {
  dateOfBirthFromAge,
  gstinCheckCharacter,
  newId,
  todayInIndia,
  type Actor,
} from '@clinickel/core';
import { DEMO_CLINIC_ID, listBranches, listMemberships, seedDemoClinic } from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readAudit } from '../audit/queries.ts';
import { registerPatient } from '../patients/commands.ts';
import { execute, query } from '../pipeline/command.ts';
import { cancelBill, issueBill, saveService, setGstin, takePayment } from './commands.ts';
import { recordExpense, saveVendor, strikeExpense } from './expenses.ts';
import { readBookFile, readGstReport } from './gst.ts';

let test: TestDatabase;
let owner: Actor & { kind: 'staff' };
let desk: Actor & { kind: 'staff' };
let branchId: string;
let patientId: string;
const today = todayInIndia(new Date());
const gstinFor = (first14: string) => first14 + gstinCheckCharacter(first14);
const ourGstin = gstinFor('27AAAAA0000A1Z');

const write = <Input>(command: Parameters<typeof execute>[1], actor: Actor, input: Input) =>
  execute(test.database, command, { actor, input, idempotencyKey: newId() });

beforeAll(async () => {
  test = await createTestDatabase();
  await seedDemoClinic(test.database);
  const members = await test.database.withTenant(DEMO_CLINIC_ID, listMemberships);
  const staff = (role: 'owner' | 'receptionist') => ({
    kind: 'staff' as const,
    clinicId: DEMO_CLINIC_ID,
    staffId: members.find((one) => one.roles.includes(role))?.id ?? '',
    roles: [role],
  });
  owner = staff('owner');
  desk = staff('receptionist');
  const [branch] = await test.database.withTenant(DEMO_CLINIC_ID, listBranches);
  branchId = branch?.id ?? '';
  await write(setGstin, owner, { branchId, gstin: ourGstin });
  ({ patientId } = await execute(test.database, registerPatient, {
    actor: desk,
    input: {
      fullName: 'Zubin Taxpayer',
      phone: '+915550009911',
      sex: 'male',
      dateOfBirth: dateOfBirthFromAge(40, today),
      dateOfBirthEstimated: false,
      preferredLanguage: 'en',
    },
  }));

  const { serviceId } = (await write(saveService, owner, {
    name: 'Peel',
    kind: 'procedure',
    pricePaise: 118_000,
    gstRate: 18,
    taxCode: '9997',
    active: true,
  })) as { serviceId: string };
  const bill = async () => {
    const line = { kind: 'service', serviceId, quantity: 1, pricePaise: 118_000 };
    const made = await execute(test.database, issueBill('H'), {
      actor: desk,
      input: { patientId, branchId, lines: [line] },
      idempotencyKey: newId(),
    });
    return made.billId;
  };
  const kept = await bill();
  const cancelled = await bill();
  await execute(test.database, cancelBill('H'), {
    actor: owner,
    input: { billId: cancelled, reason: 'Wrong item' },
    idempotencyKey: newId(),
  });
  await execute(test.database, takePayment(undefined), {
    actor: desk,
    input: {
      patientId,
      branchId,
      billId: kept,
      parts: [{ method: 'cash', amountPaise: 118_000 }],
      fromAdvancePaise: 0,
    },
    idempotencyKey: newId(),
  });

  const { vendorId } = (await write(saveVendor, owner, {
    name: 'Supplier, Pune',
    phone: null,
    gstin: gstinFor('29BBBBB0000B1Z'),
    active: true,
  })) as { vendorId: string };
  const supplies = {
    branchId,
    vendorId,
    category: 'supplies',
    description: 'Gloves',
    billNumber: 'S-1',
    amountPaise: 11_800,
    gstPaise: 1_800,
  };
  await write(recordExpense, owner, supplies);
  const { expenseId } = (await write(recordExpense, owner, {
    ...supplies,
    billNumber: 'S-2',
  })) as { expenseId: string };
  await write(strikeExpense, owner, { kind: 'expense', id: expenseId, reason: 'Entered twice' });
}, 120_000);
afterAll(() => test.database.close());

const period = { from: today, to: today };
const figures = (actor: Actor = owner, input: object = period) =>
  query(test.database, readGstReport, { actor, input }) as Promise<GstReport>;
const file = (name: BookFileKind, actor: Actor = owner) =>
  query(test.database, readBookFile, { actor, input: { ...period, file: name } });

describe('GST report', () => {
  it('adds up sales less credit notes, and purchase tax that stands', async () => {
    const report = await figures();
    expect(report.gstin).toBe(ourGstin);
    expect(report.rates).toEqual([
      { gstRate: 18, taxablePaise: 100_000, cgstPaise: 9_000, sgstPaise: 9_000 },
    ]);
    expect(report.codes).toMatchObject([{ taxCode: '9997', quantity: 1, totalPaise: 118_000 }]);
    expect(report.documents.map((row) => [row.kind, row.count])).toEqual([
      ['bill', 2],
      ['credit-note', 1],
    ]);
    expect(report.inputTax).toMatchObject([
      { billNumber: 'S-1', gstPaise: 1_800, interState: true },
    ]);
  });

  it('is empty outside the period and for another clinic', async () => {
    const empty = { rates: [], codes: [], documents: [], inputTax: [] };
    expect(await figures(owner, { from: '2020-01-01', to: '2020-01-31' })).toMatchObject(empty);
    const other = { ...owner, clinicId: newId(), staffId: newId() };
    expect(await figures(other)).toMatchObject({ ...empty, gstin: null, registrations: [] });
  });

  it('is for the owner and accountant only, and refuses a bad period', async () => {
    await expect(figures(desk)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(file('tally-vouchers', desk)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(figures(owner, { from: today, to: '2020-01-01' })).rejects.toThrow();
  });
});

describe('files', () => {
  it('writes the tables with vendor names safe', async () => {
    expect((await file('rates')).content).toContain('18,1000,90,90');
    expect((await file('input-tax')).content).toContain('"Supplier, Pune"');
  });

  it('writes Tally vouchers that balance, name no patient and use only defined ledgers', async () => {
    const vouchers = (await file('tally-vouchers')).content;
    const ledgers = (await file('tally-ledgers')).content;
    const types = [...vouchers.matchAll(/<VOUCHERTYPENAME>([^<]*)</g)].map((one) => one[1]);
    expect(types.sort()).toEqual(['Credit Note', 'Journal', 'Receipt', 'Sales', 'Sales']);
    for (const [voucher] of vouchers.matchAll(/<VOUCHER .*?<\/VOUCHER>/g)) {
      const amounts = [...voucher.matchAll(/<AMOUNT>([^<]*)</g)].map((one) =>
        Math.round(Number(one[1]) * 100),
      );
      expect(amounts.reduce((sum, one) => sum + one, 0)).toBe(0);
    }
    for (const [, name] of vouchers.matchAll(/<LEDGERNAME>([^<]*)</g)) {
      expect(ledgers).toContain(`<NAME>${name ?? ''}</NAME>`);
    }
    expect(vouchers).toContain('Input IGST');
    expect(vouchers + ledgers).not.toContain('Zubin');
  });

  it('records each file taken', async () => {
    const log = await query(test.database, readAudit, { actor: owner, input: {} });
    expect(log.entries.some((entry) => entry.action === 'books.read')).toBe(true);
  });
});
