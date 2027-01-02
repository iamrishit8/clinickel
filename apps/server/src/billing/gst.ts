/**
 * The GST figures of a period and the files that leave for the accountant and Tally, all added up
 * from the ledgers on each read. It is what this server holds: entries made on the other arrive by
 * sync.
 */
import {
  bookFileInput,
  gstReportInput,
  type BookFile,
  type BookFileKind,
  type GstReport,
  type InputTaxRow,
} from '@clinickel/contracts';
import {
  BILLING_PERMISSIONS as may,
  countsAsMoney,
  csvFile,
  expensePaymentVoucher,
  expenseVoucher,
  gstDocuments,
  gstSupplies,
  isInterState,
  newId,
  patientMoneyVoucher,
  rupees,
  saleVoucher,
  tallyLedgersFile,
  tallyVouchersFile,
  todayInIndia,
  type Actor,
} from '@clinickel/core';
import {
  billsBetween,
  billsByIds,
  creditNotesBetween,
  creditNotesForBills,
  findMembership,
  listBranches,
  listExpensePayments,
  listExpenses,
  listExpenseStrikes,
  listTaxRegistrations,
  listVendors,
  paymentsBetween,
  refundsBetween,
  type BillRow,
  type TenantTx,
} from '@clinickel/db';
import { defineQuery, staffOf } from '../pipeline/command.ts';
import { withState } from './standing.ts';

interface Period {
  from: string;
  to: string;
}

/** What of the period's ledgers is in the branches the reader works at. */
async function ledgers(tx: TenantTx, actor: Actor, { from, to }: Period) {
  const member = await findMembership(tx, staffOf(actor).staffId);
  const works = (branchId: string) =>
    !member || member.branches === 'all' || member.branches.includes(branchId);

  const bills = await billsBetween(tx, from, to);
  const notes = await creditNotesBetween(tx, from, to);
  // The bill a note cancels may be from before the period.
  const billed = new Map<string, BillRow>(
    (
      await billsByIds(
        tx,
        notes.map((note) => note.billId),
      )
    ).map((bill) => [bill.id, bill]),
  );
  // Where two servers each cancelled a bill, only the first note counts.
  const first = new Map<string, string>();
  for (const note of await creditNotesForBills(tx, [...billed.keys()])) {
    if (!first.has(note.billId)) first.set(note.billId, note.id);
  }
  const credits = notes.flatMap((note) => {
    const bill = billed.get(note.billId);
    return bill && first.get(note.billId) === note.id && works(bill.branchId)
      ? [{ note, bill }]
      : [];
  });

  const registrations = await listTaxRegistrations(tx);
  const gstinOf = (branchId: string) =>
    registrations.find((one) => one.branchId === branchId)?.gstin ?? null;
  const vendors = new Map((await listVendors(tx)).map((one) => [one.id, one.name]));
  const strikes = await listExpenseStrikes(tx);
  const struckExpenses = new Set(strikes.map((one) => one.expenseId));
  const struckPayments = new Set(strikes.map((one) => one.paymentId));
  const recorded = (await listExpenses(tx))
    .filter((row) => works(row.branchId))
    .map((row) => ({
      ...row,
      vendorName: row.vendorId ? (vendors.get(row.vendorId) ?? null) : null,
    }));

  return {
    works,
    gstinOf,
    registrations,
    bills: bills.filter((bill) => works(bill.branchId)),
    credits,
    /** All that stand, whatever their date. */
    expenses: recorded.filter((row) => !struckExpenses.has(row.id)),
    /** Struck off or not: one server may have paid what the other struck off. */
    recorded,
    struckPayments,
  };
}

type Ledgers = Awaited<ReturnType<typeof ledgers>>;

async function report(
  tx: TenantTx,
  actor: Actor,
  { from, to, gstin: asked }: Period & { gstin?: string | undefined },
): Promise<GstReport> {
  const found = await ledgers(tx, actor, { from, to });
  const branches = await listBranches(tx);

  // A bill keeps the GSTIN it was issued under, which the branch may since have changed.
  const every = new Map<string, Set<string>>();
  const known = (gstin: string | null, branchId: string) => {
    if (!gstin) return;
    every.set(gstin, (every.get(gstin) ?? new Set()).add(branchId));
  };
  for (const one of found.registrations) known(one.gstin, one.branchId);
  for (const bill of found.bills) known(bill.sheet.gstin, bill.branchId);
  for (const { bill } of found.credits) known(bill.sheet.gstin, bill.branchId);

  const registrations = [...every]
    .map(([gstin, ids]) => ({
      gstin,
      all: [...ids],
      branches: branches.filter((one) => ids.has(one.id) && found.works(one.id)),
    }))
    .filter((one) => one.branches.length > 0)
    .sort((a, b) => a.gstin.localeCompare(b.gstin));
  const chosen = registrations.find((one) => one.gstin === asked) ?? registrations[0];
  const gstin = chosen?.gstin ?? null;

  const ours = (bill: BillRow) => gstin !== null && bill.sheet.gstin === gstin;
  const bills = found.bills.filter(ours);
  const credits = found.credits.filter(({ bill }) => ours(bill));

  const inputTax: InputTaxRow[] = [];
  let taxWithoutGstinPaise = 0;
  for (const row of found.expenses) {
    if (gstin === null || found.gstinOf(row.branchId) !== gstin) continue;
    if (row.billDate < from || row.billDate > to || row.gstPaise === 0) continue;
    if (row.vendorGstin === null) {
      taxWithoutGstinPaise += row.gstPaise;
      continue;
    }
    inputTax.push({
      billDate: row.billDate,
      vendorName: row.vendorName ?? '',
      vendorGstin: row.vendorGstin,
      billNumber: row.billNumber,
      amountPaise: row.amountPaise,
      gstPaise: row.gstPaise,
      interState: isInterState(gstin, row.vendorGstin),
    });
  }

  return {
    today: todayInIndia(new Date()),
    from,
    to,
    registrations: registrations.map((one) => ({
      gstin: one.gstin,
      branches: one.branches.map((branch) => branch.name),
    })),
    gstin,
    partial: chosen !== undefined && chosen.branches.length < chosen.all.length,
    ...gstSupplies([
      ...bills.map((bill) => ({ lines: bill.lines, creditNote: false })),
      ...credits.map(({ bill }) => ({ lines: bill.lines, creditNote: true })),
    ]),
    documents: gstDocuments([
      ...bills.map((bill) => ({ kind: 'bill' as const, ...bill })),
      ...credits.map(({ note }) => ({ kind: 'credit-note' as const, ...note })),
    ]),
    inputTax,
    taxWithoutGstinPaise,
    unregisteredPaise:
      found.bills.reduce((sum, bill) => sum + (bill.sheet.gstin ? 0 : bill.totalPaise), 0) -
      found.credits.reduce((sum, { bill }) => sum + (bill.sheet.gstin ? 0 : bill.totalPaise), 0),
  };
}

/** Every branch's money, whatever the registration: these are the clinic's books. */
async function vouchers(tx: TenantTx, found: Ledgers, { from, to }: Period) {
  const { works, gstinOf, expenses } = found;
  const within = (date: string) => date >= from && date <= to;

  const payments = (await withState(tx, await paymentsBetween(tx, from, to))).filter(
    (one) => works(one.branchId) && countsAsMoney(one.state),
  );
  const numbers = new Map(
    (
      await billsByIds(
        tx,
        payments.flatMap((one) => (one.billId ? [one.billId] : [])),
      )
    ).map((bill) => [bill.id, bill.number]),
  );
  const refunds = (await refundsBetween(tx, from, to)).filter((one) => works(one.branchId));
  const owed = new Map(found.recorded.map((one) => [one.id, one]));

  return [
    ...found.bills.flatMap((bill) => saleVoucher(bill)),
    ...found.credits.flatMap(({ note, bill }) =>
      saleVoucher({ ...note, lines: bill.lines, creditNote: { againstNumber: bill.number } }),
    ),
    ...payments.flatMap((one) =>
      patientMoneyVoucher({
        ...one,
        billNumber: one.billId ? (numbers.get(one.billId) ?? null) : null,
      }),
    ),
    ...refunds.flatMap((one) => patientMoneyVoucher({ ...one, billNumber: null, refund: true })),
    ...expenses
      .filter((one) => within(one.billDate))
      .flatMap((one) =>
        expenseVoucher({ ...one, date: one.billDate, ourGstin: gstinOf(one.branchId) }),
      ),
    ...(await listExpensePayments(tx)).flatMap((one) => {
      const expense = owed.get(one.expenseId);
      if (!expense || !within(one.date) || !works(one.branchId)) return [];
      if (found.struckPayments.has(one.id)) return [];
      const { vendorName, description } = expense;
      return expensePaymentVoucher({ ...one, vendorName, description });
    }),
  ];
}

function gstCsv(file: Exclude<BookFileKind, `tally-${string}`>, figures: GstReport) {
  const amounts = (row: { taxablePaise: number; cgstPaise: number; sgstPaise: number }) => [
    rupees(row.taxablePaise),
    rupees(row.cgstPaise),
    rupees(row.sgstPaise),
  ];
  const tax = ['Taxable value', 'CGST', 'SGST'];
  switch (file) {
    case 'rates':
      return csvFile([
        ['Rate %', ...tax],
        ...figures.rates.map((row) => [row.gstRate, ...amounts(row)]),
        ['Nil rated (0%)', rupees(figures.nilPaise), 0, 0],
        ['Exempt', rupees(figures.exemptPaise), 0, 0],
      ]);
    case 'hsn':
      return csvFile([
        ['HSN/SAC', 'Rate %', 'Quantity', 'Total value', ...tax],
        ...figures.codes.map((row) => [
          row.taxCode,
          row.gstRate ?? 'Exempt',
          row.quantity,
          rupees(row.totalPaise),
          ...amounts(row),
        ]),
      ]);
    case 'documents':
      return csvFile([
        ['Document', 'Series', 'From', 'To', 'Number'],
        ...figures.documents.map((row) => [
          row.kind === 'bill' ? 'Bill' : 'Credit note',
          row.series,
          row.from,
          row.to,
          row.count,
        ]),
      ]);
    case 'input-tax':
      return csvFile([
        ['Bill date', 'Vendor', 'GSTIN', 'Bill number', 'Amount', 'GST', 'Type'],
        ...figures.inputTax.map((row) => [
          row.billDate,
          row.vendorName,
          row.vendorGstin,
          row.billNumber,
          rupees(row.amountPaise),
          rupees(row.gstPaise),
          row.interState ? 'IGST' : 'CGST+SGST',
        ]),
      ]);
  }
}

export const readGstReport = defineQuery({
  permission: may.readGst,
  input: gstReportInput,
  async run({ tx, actor, input }) {
    // Totals, vendors and bill numbers: no patient's record is shown.
    return { result: await report(tx, actor, input), viewed: [] };
  },
});

export const readBookFile = defineQuery({
  permission: may.exportBooks,
  input: bookFileInput,
  async run({ tx, actor, input }) {
    const { file, from, to } = input;
    const days = `${from}_${to}`;
    let made: BookFile;
    if (file === 'tally-ledgers' || file === 'tally-vouchers') {
      const entries = await vouchers(tx, await ledgers(tx, actor, input), input);
      const write = file === 'tally-ledgers' ? tallyLedgersFile : tallyVouchersFile;
      made = {
        filename: `${file}_${days}.xml`,
        mediaType: 'application/xml',
        content: write(entries),
      };
    } else {
      const figures = await report(tx, actor, input);
      made = {
        filename: `gst-${file}_${figures.gstin ?? 'none'}_${days}.csv`,
        mediaType: 'text/csv',
        content: gstCsv(file, figures),
      };
    }
    return {
      result: made,
      // Each file taken is recorded, whatever is in it.
      viewed: [{ entityType: 'books_export', entityId: newId(), after: { file, from, to } }],
    };
  },
});
