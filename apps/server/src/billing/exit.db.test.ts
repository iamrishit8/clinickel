/**
 * Phase 7 exit test: ledger totals always balance under randomised testing, and exported files pass
 * Tally's import format checks.
 *
 * Random business goes through the real commands, many of them refused. After it, the same money is
 * added up by separate routes, which must agree: the rows in the database, each patient's page, the
 * dues list, the cash drawer, the expense book, the GST report and the Tally files.
 *
 * The format checks are ours, written from Tally's published import envelope: no file has been
 * imported into Tally.
 */
import type { BookFile, CashDay, ExpenseBook, GstReport, PatientBills } from '@clinickel/contracts';
import {
  AppError,
  countsAsMoney,
  dateOfBirthFromAge,
  gstinCheckCharacter,
  newId,
  todayInIndia,
  type Actor,
} from '@clinickel/core';
import {
  addExpenseStrike,
  bills,
  creditNotes,
  DEMO_CLINIC_ID,
  listBranches,
  listMemberships,
  payments,
  refunds,
  seedDemoClinic,
} from '@clinickel/db';
import { createTestDatabase, type TestDatabase } from '@clinickel/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addBranch, addStaff } from '../identity/commands.ts';
import { registerPatient } from '../patients/commands.ts';
import { execute, query, type Command } from '../pipeline/command.ts';
import { countCash, openCash, readCash } from './cash.ts';
import {
  cancelBill,
  checkPayment,
  issueBill,
  refundMoney,
  saveService,
  setGstin,
  strikePayment,
  takePayment,
} from './commands.ts';
import { payExpense, readExpenses, recordExpense, saveVendor, strikeExpense } from './expenses.ts';
import { readBookFile, readGstReport } from './gst.ts';
import { readDues, readPatientBills } from './queries.ts';
import { withState } from './standing.ts';

const today = todayInIndia(new Date());
const gstinFor = (first14: string) => first14 + gstinCheckCharacter(first14);
const ourGstin = gstinFor('27AAAAA0000A1Z');

type Staff = Actor & { kind: 'staff' };

interface Clinic {
  test: TestDatabase;
  owner: Staff;
  desk: Staff;
  branchId: string;
}

async function clinic(): Promise<Clinic> {
  const test = await createTestDatabase();
  await seedDemoClinic(test.database);
  const members = await test.database.withTenant(DEMO_CLINIC_ID, listMemberships);
  const staff = (role: 'owner' | 'receptionist'): Staff => ({
    kind: 'staff',
    clinicId: DEMO_CLINIC_ID,
    staffId: members.find((one) => one.roles.includes(role))?.id ?? '',
    roles: [role],
  });
  const [branch] = await test.database.withTenant(DEMO_CLINIC_ID, listBranches);
  const made = {
    test,
    owner: staff('owner'),
    desk: staff('receptionist'),
    branchId: branch?.id ?? '',
  };
  await write(made, setGstin, made.owner, { branchId: made.branchId, gstin: ourGstin });
  return made;
}

const write = <Result = unknown>(
  { test }: Clinic,
  command: unknown,
  actor: Actor,
  input: object,
  key = newId(),
) =>
  execute(test.database, command as Command<never, never>, {
    actor,
    input,
    idempotencyKey: key,
  }) as Promise<Result>;

const ask = <Result>({ test, owner }: Clinic, definition: unknown, input: object) =>
  query(test.database, definition as Parameters<typeof query>[1], {
    actor: owner,
    input,
  }) as Promise<Result>;

let numbers = 100;
async function patient(at: Clinic) {
  numbers += 1;
  const { patientId } = await write<{ patientId: string }>(at, registerPatient, at.desk, {
    fullName: `Ledger Patient ${String(numbers)}`,
    phone: `+91555000${String(numbers).padStart(4, '0')}`,
    sex: 'female',
    dateOfBirth: dateOfBirthFromAge(40, today),
    dateOfBirthEstimated: false,
    preferredLanguage: 'en',
  });
  return patientId;
}

const sum = <Row>(rows: readonly Row[], of: (row: Row) => number) =>
  rows.reduce((total, row) => total + of(row), 0);

/** A strict enough reading of XML for files this simple: tags nest and close, text is escaped. */
function wellFormed(xml: string) {
  const open: string[] = [];
  const body = xml.replace(/^<\?xml version="1\.0" encoding="UTF-8"\?>\n/, '');
  expect(body).not.toBe(xml);
  const token =
    /<(\/?)([A-Za-z][A-Za-z0-9._:-]*)((?:\s+[A-Za-z:]+="[^"<&]*(?:&[a-z]+;[^"<&]*)*")*)\s*>|([^<]+)/g;
  let read = 0;
  for (const found of body.matchAll(token)) {
    expect(found.index).toBe(read);
    read += found[0].length;
    const [, closing, name, , text] = found;
    if (text !== undefined) expect(text.replace(/&(amp|lt|gt|quot);/g, '')).not.toMatch(/[&>]/);
    else if (closing) expect(open.pop()).toBe(name);
    else open.push(name ?? '');
  }
  expect(read).toBe(body.length);
  expect(open).toEqual([]);
}

const one = (xml: string, tag: string) => {
  const found = [...xml.matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, 'g'))];
  expect(found, tag).toHaveLength(1);
  return found[0]?.[1] ?? '';
};

const envelope = (xml: string, report: string) => {
  wellFormed(xml);
  expect(xml).toContain('<HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>');
  expect(xml).toContain(`<REQUESTDESC><REPORTNAME>${report}</REPORTNAME></REQUESTDESC>`);
};

/** Tally's own groups, under which every ledger must sit to be accepted. */
const GROUPS = [
  'Sundry Debtors',
  'Sundry Creditors',
  'Sales Accounts',
  'Duties &amp; Taxes',
  'Indirect Expenses',
  'Cash-in-Hand',
  'Bank Accounts',
];

/** Checks both files as Tally would read them, and gives each ledger's balance, debit positive. */
function tallyBalances(ledgerFile: string, voucherFile: string) {
  envelope(ledgerFile, 'All Masters');
  envelope(voucherFile, 'Vouchers');
  const defined = [
    ...ledgerFile.matchAll(/<LEDGER NAME="([^"]*)" ACTION="Create">(.*?)<\/LEDGER>/g),
  ];
  for (const [, name, inside = ''] of defined) {
    expect(one(inside, 'NAME')).toBe(name);
    expect(GROUPS).toContain(one(inside, 'PARENT'));
  }
  const names = defined.map(([, name = '']) => name);
  expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(names.length);

  const balances = new Map<string, number>();
  const ids = new Set<string>();
  for (const [voucher, type] of voucherFile.matchAll(
    /<VOUCHER REMOTEID="[^"]+" VCHTYPE="([^"]+)" ACTION="Create">.*?<\/VOUCHER>/g,
  )) {
    expect(['Sales', 'Credit Note', 'Receipt', 'Payment', 'Journal']).toContain(type);
    expect(one(voucher, 'VOUCHERTYPENAME')).toBe(type);
    expect(one(voucher, 'DATE')).toBe(today.replaceAll('-', ''));
    ids.add(one(voucher, 'GUID'));
    expect(names).toContain(one(voucher, 'PARTYLEDGERNAME'));
    let total = 0;
    const entries = [
      ...voucher.matchAll(/<ALLLEDGERENTRIES\.LIST>(.*?)<\/ALLLEDGERENTRIES\.LIST>/g),
    ];
    expect(entries.length).toBeGreaterThan(1);
    for (const [, entry = ''] of entries) {
      const name = one(entry, 'LEDGERNAME');
      expect(names).toContain(name);
      const amount = one(entry, 'AMOUNT');
      expect(amount).toMatch(/^-?\d+\.\d{2}$/);
      const debit = -Math.round(Number(amount) * 100);
      expect(one(entry, 'ISDEEMEDPOSITIVE')).toBe(debit > 0 ? 'Yes' : 'No');
      total += debit;
      balances.set(name, (balances.get(name) ?? 0) + debit);
    }
    expect(total).toBe(0);
  }
  expect(ids.size).toBe(voucherFile.split('<VOUCHER ').length - 1);
  return (ledger: (name: string) => boolean) =>
    sum(
      [...balances].filter(([name]) => ledger(name)),
      ([, paise]) => paise,
    );
}

async function books(at: Clinic) {
  const period = { from: today, to: today };
  const file = async (name: string) =>
    (await ask<BookFile>(at, readBookFile, { ...period, file: name })).content;
  return {
    balance: tallyBalances(await file('tally-ledgers'), await file('tally-vouchers')),
    gst: await ask<GstReport>(at, readGstReport, period),
  };
}

describe('Phase 7 exit', () => {
  const SEEDS = [7, 1_234, 98_765];
  let at: Clinic;
  beforeAll(async () => {
    at = await clinic();
  }, 120_000);
  afterAll(() => at.test.database.close());

  it('balances every ledger however money is taken, given back and paid out', async () => {
    const { owner, desk, branchId } = at;
    const items: { serviceId: string; pricePaise: number }[] = [];
    for (const [index, gstRate] of [null, 0, 5, 18, 40].entries()) {
      const pricePaise = 9_999 + index * 3_701;
      const { serviceId } = await write<{ serviceId: string }>(at, saveService, owner, {
        name: `Item & <${String(index)}>`,
        kind: 'procedure',
        pricePaise,
        gstRate,
        taxCode: '9993',
        active: true,
      });
      items.push({ serviceId, pricePaise });
    }
    const vendors: string[] = [];
    for (const [name, gstin] of [
      ['Patients', null],
      ['Local "Supplies" & Co', gstinFor('27BBBBB0000B1Z')],
      ['Far Supplier', gstinFor('29CCCCC0000C1Z')],
    ] as const) {
      const made = await write<{ vendorId: string }>(at, saveVendor, owner, {
        name,
        phone: null,
        gstin,
        active: true,
      });
      vendors.push(made.vendorId);
    }
    const patients = [await patient(at), await patient(at), await patient(at)];
    await write(at, openCash, desk, { branchId, openingPaise: 5_000_000 });

    const done = new Map<string, number>();
    const issued: { billId: string; patientId: string }[] = [];
    const taken: string[] = [];
    const expenses: string[] = [];
    const expensePaid: string[] = [];

    for (const seed of SEEDS) {
      let state = seed;
      const random = (below: number) => {
        state = (state * 48_271) % 2_147_483_647;
        return state % below;
      };
      const pick = <Item>(list: readonly Item[]) => list[random(list.length)] as Item;
      const point = () => pick(['H', 'C'] as const);
      const amount = () => 1 + random(20_000);

      /** A refusal is part of the mix; anything else is a failure. */
      const attempt = async <Result>(name: string, run: () => Promise<Result>) => {
        try {
          const result = await run();
          done.set(name, (done.get(name) ?? 0) + 1);
          return result;
        } catch (thrown) {
          if (thrown instanceof AppError) return undefined;
          throw thrown;
        }
      };
      const pay = (patientId: string, billId: string | undefined, key?: string) => {
        const fromAdvancePaise = billId && !random(3) ? random(4_000) : 0;
        const parts = Array.from(
          { length: fromAdvancePaise && !random(3) ? 0 : 1 + random(2) },
          () => ({
            method: pick(['cash', 'upi', 'card'] as const),
            amountPaise: amount(),
          }),
        );
        return write<{ paymentIds: string[] }>(
          at,
          takePayment(undefined),
          desk,
          { patientId, branchId, ...(billId && { billId }), parts, fromAdvancePaise },
          key,
        );
      };

      const steps: [string, number, () => Promise<unknown>][] = [
        [
          'bill',
          5,
          async () => {
            const patientId = pick(patients);
            const lines = Array.from({ length: 1 + random(3) }, () => ({
              kind: 'service',
              ...pick(items),
              quantity: 1 + random(3),
            }));
            const discount = random(3)
              ? undefined
              : { paise: 1 + random(9_000), reason: 'Regular patient' };
            const made = await write<{ billId: string }>(at, issueBill(point()), owner, {
              patientId,
              branchId,
              lines,
              ...(discount && { discount }),
            });
            issued.push({ billId: made.billId, patientId });
          },
        ],
        [
          'pay',
          8,
          async () => {
            const bill = issued.length && random(5) ? pick(issued) : undefined;
            const patientId = bill?.patientId ?? pick(patients);
            const key = newId();
            const made = await pay(patientId, bill?.billId, key);
            taken.push(...made.paymentIds);
          },
        ],
        [
          'cancel',
          1,
          async () => {
            if (issued.length === 0) return;
            await write(at, cancelBill(point()), owner, {
              billId: pick(issued).billId,
              reason: 'Wrong item',
            });
          },
        ],
        [
          'refund',
          2,
          () =>
            write(at, refundMoney, desk, {
              patientId: pick(patients),
              branchId,
              method: pick(['cash', 'upi', 'card']),
              amountPaise: 1 + random(3_000),
              reason: 'Money returned',
            }),
        ],
        [
          'strike',
          2,
          async () => {
            if (taken.length === 0) return;
            await write(at, strikePayment, owner, {
              paymentId: pick(taken),
              reason: 'Typed twice',
            });
          },
        ],
        [
          'check',
          2,
          async () => {
            if (taken.length === 0) return;
            await write(at, checkPayment, owner, {
              paymentId: pick(taken),
              received: random(3) > 0,
            });
          },
        ],
        [
          'expense',
          2,
          async () => {
            const vendorId = random(4) ? pick(vendors) : undefined;
            const amountPaise = 100 + random(30_000);
            const paid = !vendorId || random(2);
            const made = await write<{ expenseId: string }>(at, recordExpense, owner, {
              branchId,
              ...(vendorId && { vendorId, billNumber: newId().slice(-12) }),
              category: pick(['medicines', 'supplies', 'rent', 'other']),
              description: 'Bought <things> & paid',
              amountPaise,
              gstPaise: random(2) ? random(Math.floor(amountPaise / 5)) : 0,
              ...(paid && {
                payment: { method: pick(['cash', 'bank', 'cheque']), amountPaise },
              }),
            });
            expenses.push(made.expenseId);
          },
        ],
        [
          'payExpense',
          2,
          async () => {
            if (expenses.length === 0) return;
            await write(at, payExpense, owner, {
              expenseId: pick(expenses),
              branchId,
              method: pick(['cash', 'upi', 'bank']),
              amountPaise: 1 + random(10_000),
            });
          },
        ],
        [
          'strikeExpense',
          2,
          async () => {
            const book = await ask<ExpenseBook>(at, readExpenses, {});
            expensePaid.splice(
              0,
              expensePaid.length,
              ...book.expenses.flatMap((each) => each.payments.map((paid) => paid.id)),
            );
            const kind = random(2) ? ('payment' as const) : ('expense' as const);
            const from = kind === 'payment' ? expensePaid : expenses;
            if (from.length === 0) return;
            await write(at, strikeExpense, owner, { kind, id: pick(from), reason: 'Twice' });
          },
        ],
        [
          'count',
          1,
          async () => {
            const day = await ask<CashDay>(at, readCash, {});
            const expectedPaise = day.drawers[0]?.expectedPaise ?? 0;
            const countedPaise = Math.max(expectedPaise + random(3) - 1, 0);
            await write(at, countCash, desk, {
              branchId,
              expectedPaise,
              countedPaise,
              ...(countedPaise !== expectedPaise && { reason: 'Loose change' }),
            });
          },
        ],
      ];
      const weighted = steps.flatMap(([name, weight, run]) =>
        Array.from({ length: weight }, () => ({ name, run })),
      );
      for (let step = 0; step < 150; step += 1) {
        const { name, run } = pick(weighted);
        await attempt(name, run);
      }
      // Two counters at once take the whole of one bill: only what is due is taken.
      const [last] = issued.slice(-1);
      if (last) {
        const page = await ask<PatientBills>(at, readPatientBills, { patientId: last.patientId });
        const duePaise = page.bills.find((each) => each.id === last.billId)?.standing.duePaise ?? 0;
        if (duePaise > 0) {
          const both = await Promise.allSettled(
            [1, 2].map(() =>
              write(at, takePayment(undefined), desk, {
                patientId: last.patientId,
                branchId,
                billId: last.billId,
                parts: [{ method: 'card', amountPaise: duePaise }],
                fromAdvancePaise: 0,
              }),
            ),
          );
          expect(both.map((each) => each.status).sort()).toEqual(['fulfilled', 'rejected']);
        }
      }
    }

    // The mix did reach every kind of entry.
    for (const name of [
      'bill',
      'pay',
      'cancel',
      'refund',
      'strike',
      'check',
      'expense',
      'payExpense',
      'strikeExpense',
      'count',
    ]) {
      expect(done.get(name) ?? 0, name).toBeGreaterThan(2);
    }

    // The rows themselves, read apart from what the screens add up.
    const rows = await at.test.database.withTenant(DEMO_CLINIC_ID, async (tx) => ({
      bills: await tx.select().from(bills),
      notes: await tx.select().from(creditNotes),
      payments: await withState(tx, await tx.select().from(payments)),
      refunds: await tx.select().from(refunds),
    }));
    const cancelled = new Set(rows.notes.map((note) => note.billId));
    const live = rows.bills.filter((bill) => !cancelled.has(bill.id));
    const received = rows.payments.filter((payment) => countsAsMoney(payment.state));
    for (const bill of rows.bills) {
      expect(sum(bill.lines, (line) => line.amountPaise)).toBe(bill.totalPaise);
      expect(bill.taxablePaise + bill.cgstPaise + bill.sgstPaise).toBe(bill.totalPaise);
    }
    for (const list of [rows.bills, rows.notes]) {
      // Each series runs without a gap or a repeat.
      for (const series of new Set(list.map((each) => each.series))) {
        const used = list.filter((each) => each.series === series).map((each) => each.sequence);
        expect(used.sort((a, b) => a - b)).toEqual(used.map((_, index) => index + 1));
      }
    }

    // Each patient's page.
    let duePaise = 0;
    let heldPaise = 0;
    for (const patientId of patients) {
      const page = await ask<PatientBills>(at, readPatientBills, { patientId });
      const onBills = sum(
        page.bills,
        ({ standing }) => standing.paidPaise - standing.overpaidPaise,
      );
      const net =
        sum(
          received.filter((each) => each.patientId === patientId),
          (each) => each.amountPaise,
        ) -
        sum(
          rows.refunds.filter((each) => each.patientId === patientId),
          (each) => each.amountPaise,
        );
      expect(onBills + page.advanceHeldPaise).toBe(net);
      expect(page.advanceHeldPaise).toBeGreaterThanOrEqual(0);
      expect(page.refundablePaise).toBeLessThanOrEqual(page.advanceHeldPaise);
      for (const { standing, totalPaise, creditNote } of page.bills) {
        expect(standing.paidPaise - standing.overpaidPaise + standing.duePaise).toBe(
          creditNote ? 0 : totalPaise,
        );
      }
      duePaise += sum(page.bills, (bill) => bill.standing.duePaise);
      heldPaise += page.advanceHeldPaise;
    }
    const dues = await ask<{ totalDuePaise: number }>(at, readDues, {});
    expect(dues.totalDuePaise).toBe(duePaise);

    // The expense book.
    const book = await ask<ExpenseBook>(at, readExpenses, {});
    for (const expense of book.expenses) {
      expect(expense.paidPaise + expense.duePaise).toBe(expense.struck ? 0 : expense.amountPaise);
    }

    // Tally's ledgers say what the patients' pages, the expense book and the drawer say.
    const { balance, gst } = await books(at);
    expect(balance((name) => name === 'Patients')).toBe(duePaise - heldPaise);
    const owedToThem = (name: string) =>
      ['Patients (vendor)', 'Local &quot;Supplies&quot; &amp; Co', 'Far Supplier'].includes(name) ||
      name === 'Expenses payable';
    expect(-balance(owedToThem)).toBe(book.totalDuePaise);
    const day = await ask<CashDay>(at, readCash, {});
    expect(day.drawers[0]?.expectedPaise).toBe(5_000_000 + balance((name) => name === 'Cash'));

    // Sales and tax agree between the bills, Tally and the GST report.
    const sales = sum(live, (bill) => bill.totalPaise);
    const tax = sum(live, (bill) => bill.cgstPaise + bill.sgstPaise);
    expect(-balance((name) => name.startsWith('Sales - ') || name.startsWith('Output '))).toBe(
      sales,
    );
    expect(-balance((name) => name.startsWith('Output '))).toBe(tax);
    expect(
      sum(gst.rates, (row) => row.taxablePaise + row.cgstPaise + row.sgstPaise) +
        gst.exemptPaise +
        gst.nilPaise,
    ).toBe(sales);
    expect(sum(gst.rates, (row) => row.cgstPaise + row.sgstPaise)).toBe(tax);
    expect(sum(gst.codes, (row) => row.totalPaise)).toBe(sales);
  }, 120_000);

  it('keeps in Tally money one server paid on an expense the other struck off', async () => {
    const { owner, branchId, test } = at;
    const cash = async () => (await books(at)).balance((name) => name === 'Cash');
    const before = await cash();
    const { expenseId } = await write<{ expenseId: string }>(at, recordExpense, owner, {
      branchId,
      category: 'other',
      description: 'Courier',
      amountPaise: 700,
      gstPaise: 0,
      payment: { method: 'cash', amountPaise: 700 },
    });
    // As sync would bring it: the strike-off was made where the payment was not yet known.
    await test.database.withTenant(DEMO_CLINIC_ID, (tx) =>
      addExpenseStrike(tx, {
        clinicId: DEMO_CLINIC_ID,
        expenseId,
        membershipId: owner.staffId,
        reason: 'Entered twice',
        struckAt: new Date(),
      }),
    );
    expect(await cash()).toBe(before - 700);
  });

  it('lets nobody settle or strike off money of a branch they do not work at', async () => {
    const { owner, branchId } = at;
    const patientId = await patient(at);
    const { paymentIds } = await write<{ paymentIds: string[] }>(
      at,
      takePayment(undefined),
      owner,
      {
        patientId,
        branchId,
        parts: [{ method: 'upi', amountPaise: 500 }],
        fromAdvancePaise: 0,
      },
    );
    const other = await write<{ branchId: string }>(at, addBranch, owner, {
      name: 'Second',
      address: '1 Example Road',
      city: 'Pune',
      state: 'Maharashtra',
      pinCode: '411001',
      phone: '020 5550 0000',
    });
    const { staffId } = await write<{ staffId: string }>(at, addStaff, owner, {
      fullName: 'Books Elsewhere',
      phone: '5550007777',
      roles: ['accountant'],
      branches: [other.branchId],
    });
    const away: Actor = {
      kind: 'staff',
      clinicId: DEMO_CLINIC_ID,
      staffId,
      roles: ['accountant'],
    };
    const paymentId = paymentIds[0] ?? '';
    await expect(
      write(at, checkPayment, away, { paymentId, received: true }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      write(at, strikePayment, away, { paymentId, reason: 'Typed twice' }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });
});
