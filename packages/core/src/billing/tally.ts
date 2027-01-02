/**
 * The books as Tally imports them: one file of ledgers, then one of vouchers. Every voucher
 * balances. Patients are one ledger and no voucher names one, so the accountant's books hold no
 * patient's details. Each voucher carries its record's ID as its GUID, which is meant to stop a
 * second import of a period adding it twice; that has not been tried in Tally.
 */
import type { GstRate } from '@clinickel/contracts';
import type { ExpenseCategory, ExpensePayMethod } from './expenses.ts';
import { isInterState } from './gst.ts';
import type { BillLine } from './tax.ts';

export type TallyGroup =
  | 'Sundry Debtors'
  | 'Sundry Creditors'
  | 'Sales Accounts'
  | 'Duties & Taxes'
  | 'Indirect Expenses'
  | 'Cash-in-Hand'
  | 'Bank Accounts';

export interface TallyLedger {
  name: string;
  group: TallyGroup;
}

export type TallyVoucherType = 'Sales' | 'Credit Note' | 'Receipt' | 'Payment' | 'Journal';

export interface TallyVoucher {
  id: string;
  type: TallyVoucherType;
  /** `YYYY-MM-DD`. */
  date: string;
  /** Tally numbers the voucher itself where null. */
  number: string | null;
  party: string;
  narration: string;
  /** Positive is a debit, negative a credit. */
  entries: { ledger: TallyLedger; debitPaise: number }[];
}

const ledger = (name: string, group: TallyGroup): TallyLedger => ({ name, group });

const PATIENTS = ledger('Patients', 'Sundry Debtors');
const UNNAMED_PAYABLE = ledger('Expenses payable', 'Sundry Creditors');
const MONEY: Record<ExpensePayMethod, TallyLedger> = {
  cash: ledger('Cash', 'Cash-in-Hand'),
  upi: ledger('Bank - UPI', 'Bank Accounts'),
  card: ledger('Bank - Card', 'Bank Accounts'),
  bank: ledger('Bank - Transfer', 'Bank Accounts'),
  cheque: ledger('Bank - Cheque', 'Bank Accounts'),
};
const CATEGORY: Record<ExpenseCategory, string> = {
  medicines: 'Medicines bought',
  supplies: 'Clinic supplies',
  lab: 'Lab charges',
  rent: 'Rent',
  salaries: 'Salaries',
  utilities: 'Utilities',
  maintenance: 'Repairs and maintenance',
  other: 'Other expenses',
};

const sales = (rate: GstRate | null) =>
  ledger(rate === null ? 'Sales - exempt' : `Sales - GST ${String(rate)}%`, 'Sales Accounts');
const tax = (name: string) => ledger(name, 'Duties & Taxes');

/** Adds up by ledger, drops what comes to nothing, and refuses a voucher that does not balance. */
function voucher(
  details: Omit<TallyVoucher, 'entries'>,
  entries: readonly TallyVoucher['entries'][number][],
): TallyVoucher[] {
  const byName = new Map<string, TallyVoucher['entries'][number]>();
  for (const entry of entries) {
    const so = byName.get(entry.ledger.name);
    byName.set(entry.ledger.name, {
      ledger: entry.ledger,
      debitPaise: (so?.debitPaise ?? 0) + entry.debitPaise,
    });
  }
  const kept = [...byName.values()].filter((entry) => entry.debitPaise !== 0);
  if (kept.reduce((sum, entry) => sum + entry.debitPaise, 0) !== 0) {
    throw new Error(`Voucher ${details.id} does not balance`);
  }
  return kept.length === 0 ? [] : [{ ...details, entries: kept }];
}

/** A bill, or with `creditNote` the note that takes it back. */
export function saleVoucher(bill: {
  id: string;
  date: string;
  number: string;
  lines: readonly BillLine[];
  creditNote?: { againstNumber: string };
}): TallyVoucher[] {
  const sign = bill.creditNote ? -1 : 1;
  const entries = bill.lines.flatMap((line) => [
    { ledger: PATIENTS, debitPaise: sign * line.amountPaise },
    { ledger: sales(line.gstRate), debitPaise: -sign * line.taxablePaise },
    { ledger: tax('Output CGST'), debitPaise: -sign * line.cgstPaise },
    { ledger: tax('Output SGST'), debitPaise: -sign * line.sgstPaise },
  ]);
  return voucher(
    {
      id: bill.id,
      type: bill.creditNote ? 'Credit Note' : 'Sales',
      date: bill.date,
      number: bill.number,
      party: PATIENTS.name,
      narration: bill.creditNote
        ? `Cancels bill ${bill.creditNote.againstNumber}`
        : `Bill ${bill.number}`,
    },
    entries,
  );
}

/** Money from a patient, or with `refund` money given back. Advance used moves no money. */
export function patientMoneyVoucher(entry: {
  id: string;
  date: string;
  method: ExpensePayMethod;
  amountPaise: number;
  reference: string | null;
  billNumber: string | null;
  refund?: boolean;
}): TallyVoucher[] {
  const sign = entry.refund ? -1 : 1;
  const money = MONEY[entry.method];
  const what = entry.refund
    ? 'Money given back'
    : entry.billNumber
      ? `Received on bill ${entry.billNumber}`
      : 'Advance received';
  return voucher(
    {
      id: entry.id,
      type: entry.refund ? 'Payment' : 'Receipt',
      date: entry.date,
      number: null,
      party: PATIENTS.name,
      narration: [what, entry.reference].filter(Boolean).join(', '),
    },
    [
      { ledger: money, debitPaise: sign * entry.amountPaise },
      { ledger: PATIENTS, debitPaise: -sign * entry.amountPaise },
    ],
  );
}

const FIXED_NAMES = new Set(
  [
    PATIENTS.name,
    UNNAMED_PAYABLE.name,
    ...Object.values(MONEY).map((one) => one.name),
    ...Object.values(CATEGORY),
    ...([null, 0, 5, 18, 40] as const).map((rate) => sales(rate).name),
    ...['Output CGST', 'Output SGST', 'Input CGST', 'Input SGST', 'Input IGST'],
  ].map((name) => name.toLowerCase()),
);

/** A vendor's ledger, which must not merge with one of the fixed ones. */
export const vendorLedger = (name: string | null): TallyLedger =>
  name === null
    ? UNNAMED_PAYABLE
    : ledger(FIXED_NAMES.has(name.toLowerCase()) ? `${name} (vendor)` : name, 'Sundry Creditors');

export function expenseVoucher(expense: {
  id: string;
  date: string;
  category: ExpenseCategory;
  description: string;
  billNumber: string | null;
  vendorName: string | null;
  amountPaise: number;
  gstPaise: number;
  /** The branch's and the vendor's, where both are known: only then is tax booked apart. */
  ourGstin: string | null;
  vendorGstin: string | null;
}): TallyVoucher[] {
  const { amountPaise, gstPaise, ourGstin, vendorGstin } = expense;
  const vendor = vendorLedger(expense.vendorName);
  const apart = ourGstin && vendorGstin ? gstPaise : 0;
  const half = Math.floor(apart / 2);
  const input =
    ourGstin && vendorGstin && isInterState(ourGstin, vendorGstin)
      ? [{ ledger: tax('Input IGST'), debitPaise: apart }]
      : [
          { ledger: tax('Input CGST'), debitPaise: half },
          { ledger: tax('Input SGST'), debitPaise: apart - half },
        ];
  return voucher(
    {
      id: expense.id,
      type: 'Journal',
      date: expense.date,
      number: null,
      party: vendor.name,
      narration: [expense.description, expense.billNumber && `bill ${expense.billNumber}`]
        .filter(Boolean)
        .join(', '),
    },
    [
      {
        ledger: ledger(CATEGORY[expense.category], 'Indirect Expenses'),
        debitPaise: amountPaise - apart,
      },
      ...input,
      { ledger: vendor, debitPaise: -amountPaise },
    ],
  );
}

export function expensePaymentVoucher(payment: {
  id: string;
  date: string;
  method: ExpensePayMethod;
  amountPaise: number;
  reference: string | null;
  vendorName: string | null;
  description: string;
}): TallyVoucher[] {
  const vendor = vendorLedger(payment.vendorName);
  return voucher(
    {
      id: payment.id,
      type: 'Payment',
      date: payment.date,
      number: null,
      party: vendor.name,
      narration: [payment.description, payment.reference].filter(Boolean).join(', '),
    },
    [
      { ledger: vendor, debitPaise: payment.amountPaise },
      { ledger: MONEY[payment.method], debitPaise: -payment.amountPaise },
    ],
  );
}

const xml = (text: string) =>
  text
    // Control characters are not allowed in XML at all.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\ufffe\uffff]+/g, ' ')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const envelope = (report: 'All Masters' | 'Vouchers', messages: readonly string[]) =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<ENVELOPE>',
    '<HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>',
    '<BODY><IMPORTDATA>',
    `<REQUESTDESC><REPORTNAME>${report}</REPORTNAME></REQUESTDESC>`,
    '<REQUESTDATA>',
    ...messages.map((one) => `<TALLYMESSAGE xmlns:UDF="TallyUDF">${one}</TALLYMESSAGE>`),
    '</REQUESTDATA>',
    '</IMPORTDATA></BODY>',
    '</ENVELOPE>',
    '',
  ].join('\n');

/** The ledgers the vouchers use. */
export function tallyLedgersFile(vouchers: readonly TallyVoucher[]): string {
  const ledgers = new Map(
    vouchers.flatMap((one) => one.entries).map(({ ledger }) => [ledger.name, ledger]),
  );
  return envelope(
    'All Masters',
    [...ledgers.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(
        ({ name, group }) =>
          `<LEDGER NAME="${xml(name)}" ACTION="Create">` +
          `<NAME.LIST><NAME>${xml(name)}</NAME></NAME.LIST>` +
          `<PARENT>${xml(group)}</PARENT></LEDGER>`,
      ),
  );
}

/** Tally writes a debit as "deemed positive" with a minus amount, and a credit the other way. */
const amount = (debitPaise: number) => (-debitPaise / 100).toFixed(2);

export function tallyVouchersFile(vouchers: readonly TallyVoucher[]): string {
  return envelope(
    'Vouchers',
    [...vouchers]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map(
        (one) =>
          `<VOUCHER REMOTEID="clinickel-${xml(one.id)}" VCHTYPE="${one.type}" ACTION="Create">` +
          `<DATE>${one.date.replaceAll('-', '')}</DATE>` +
          `<GUID>clinickel-${xml(one.id)}</GUID>` +
          `<VOUCHERTYPENAME>${one.type}</VOUCHERTYPENAME>` +
          (one.number === null ? '' : `<VOUCHERNUMBER>${xml(one.number)}</VOUCHERNUMBER>`) +
          `<PARTYLEDGERNAME>${xml(one.party)}</PARTYLEDGERNAME>` +
          `<NARRATION>${xml(one.narration)}</NARRATION>` +
          one.entries
            .map(
              (entry) =>
                '<ALLLEDGERENTRIES.LIST>' +
                `<LEDGERNAME>${xml(entry.ledger.name)}</LEDGERNAME>` +
                `<ISDEEMEDPOSITIVE>${entry.debitPaise > 0 ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>` +
                `<AMOUNT>${amount(entry.debitPaise)}</AMOUNT>` +
                '</ALLLEDGERENTRIES.LIST>',
            )
            .join('') +
          '</VOUCHER>',
      ),
  );
}
