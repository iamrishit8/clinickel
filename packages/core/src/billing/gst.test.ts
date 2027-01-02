import { describe, expect, it } from 'vitest';
import { csvFile } from './csv.ts';
import { gstDocuments, gstSupplies } from './gst.ts';
import {
  expensePaymentVoucher,
  expenseVoucher,
  patientMoneyVoucher,
  saleVoucher,
  tallyLedgersFile,
  tallyVouchersFile,
  vendorLedger,
  type TallyVoucher,
} from './tally.ts';
import { billLines } from './tax.ts';

const charge = (pricePaise: number, gstRate: 0 | 5 | 18 | null, taxCode = '9993') => ({
  description: 'Item',
  taxCode,
  quantity: 1,
  unitPricePaise: pricePaise,
  gstRate,
});
const mixed = billLines([charge(11_800, 18), charge(5_000, null), charge(700, 0)], true);

const total = (vouchers: readonly TallyVoucher[], name: string) =>
  vouchers
    .flatMap((one) => one.entries)
    .filter((entry) => entry.ledger.name === name)
    .reduce((sum, entry) => sum + entry.debitPaise, 0);

describe('GST figures', () => {
  it('adds up by rate and code, with exempt and nil apart', () => {
    const report = gstSupplies([{ lines: mixed, creditNote: false }]);
    expect(report.rates).toEqual([
      { gstRate: 18, taxablePaise: 10_000, cgstPaise: 900, sgstPaise: 900 },
    ]);
    expect(report).toMatchObject({ exemptPaise: 5_000, nilPaise: 700 });
    expect(report.codes.map((row) => [row.gstRate, row.totalPaise])).toEqual([
      [null, 5_000],
      [0, 700],
      [18, 11_800],
    ]);
  });

  it('takes a credit note away', () => {
    const report = gstSupplies([
      { lines: mixed, creditNote: false },
      { lines: mixed, creditNote: true },
    ]);
    expect(report).toMatchObject({ exemptPaise: 0, nilPaise: 0 });
    expect(report.rates[0]).toMatchObject({ taxablePaise: 0, cgstPaise: 0 });
    expect(report.codes.every((row) => row.quantity === 0 && row.totalPaise === 0)).toBe(true);
  });

  it('lists each series of each year from first to last', () => {
    const issued = (year: string, sequence: number) => ({
      kind: 'bill' as const,
      series: 'AAH',
      sequence,
      number: `AAH/${year}-0000${String(sequence)}`,
    });
    expect(gstDocuments([issued('2627', 3), issued('2627', 2), issued('2728', 1)])).toEqual([
      { kind: 'bill', series: 'AAH', from: 'AAH/2627-00002', to: 'AAH/2627-00003', count: 2 },
      { kind: 'bill', series: 'AAH', from: 'AAH/2728-00001', to: 'AAH/2728-00001', count: 1 },
    ]);
  });
});

describe('CSV', () => {
  it('quotes commas and defuses formulas, leaving minus numbers be', () => {
    expect(csvFile([['a,b', '=1+1', -5, null, 'say "x"']])).toBe(
      '"a,b",\'=1+1,-5,,"say ""x"""\r\n',
    );
  });
});

describe('Tally', () => {
  const sale = { id: 'b1', date: '2026-12-15', number: 'AAH/2627-00001', lines: mixed };

  it('balances the ledgers under random business', () => {
    let seed = 7;
    const random = (below: number) => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % below;
    };
    for (let run = 0; run < 200; run++) {
      const lines = billLines(
        Array.from({ length: 1 + random(5) }, () =>
          charge(1 + random(1_000_000), ([0, 5, 18, null] as const)[random(4)] ?? null),
        ),
        true,
      );
      const amountPaise = lines.reduce((sum, line) => sum + line.amountPaise, 0);
      const gstPaise = random(amountPaise + 1);
      const ourGstin = '27X';
      const vendorGstin = random(2) ? '27Y' : '29Y';
      const vouchers = [
        ...saleVoucher({ ...sale, lines }),
        ...patientMoneyVoucher({
          id: 'p',
          date: sale.date,
          method: 'upi',
          amountPaise,
          reference: null,
          billNumber: sale.number,
        }),
        ...expenseVoucher({
          id: 'e',
          date: sale.date,
          category: 'rent',
          description: 'Rent',
          billNumber: null,
          vendorName: 'Landlord',
          amountPaise,
          gstPaise,
          ourGstin,
          vendorGstin,
        }),
        ...expensePaymentVoucher({
          id: 'x',
          date: sale.date,
          method: 'bank',
          amountPaise,
          reference: null,
          vendorName: 'Landlord',
          description: 'Rent',
        }),
      ];
      for (const one of vouchers) {
        expect(one.entries.reduce((sum, entry) => sum + entry.debitPaise, 0)).toBe(0);
      }
      // Paid in full, so neither side is left owing.
      expect(total(vouchers, 'Patients')).toBe(0);
      expect(total(vouchers, 'Landlord')).toBe(0);
    }
  });

  it('undoes a bill with its credit note', () => {
    const vouchers = [
      ...saleVoucher(sale),
      ...saleVoucher({ ...sale, id: 'c1', creditNote: { againstNumber: sale.number } }),
    ];
    expect(vouchers.map((one) => one.type)).toEqual(['Sales', 'Credit Note']);
    for (const name of ['Patients', 'Sales - GST 18%', 'Output CGST', 'Sales - exempt']) {
      expect(total(vouchers, name)).toBe(0);
    }
  });

  it('writes debits and credits as Tally reads them, with every ledger used defined', () => {
    const vouchers = saleVoucher(sale);
    const file = tallyVouchersFile(vouchers);
    expect(file).toContain('<TALLYREQUEST>Import Data</TALLYREQUEST>');
    expect(file).toContain('<REPORTNAME>Vouchers</REPORTNAME>');
    expect(file).toContain('<DATE>20261215</DATE>');
    expect(file).toContain(
      '<LEDGERNAME>Patients</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-175.00</AMOUNT>',
    );
    expect(file).toContain(
      '<LEDGERNAME>Output CGST</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>9.00</AMOUNT>',
    );
    const ledgers = tallyLedgersFile(vouchers);
    const defined = [...ledgers.matchAll(/<NAME>([^<]*)<\/NAME>/g)].map((found) => found[1]);
    const used = [...file.matchAll(/<LEDGERNAME>([^<]*)</g)].map((found) => found[1]);
    expect(new Set(defined)).toEqual(new Set(used));
  });

  it('escapes what was typed, and keeps a vendor apart from a fixed ledger', () => {
    const file = tallyVouchersFile(
      expenseVoucher({
        id: 'e',
        date: '2026-12-01',
        category: 'other',
        description: 'Nuts & <bolts>\u0007',
        billNumber: null,
        vendorName: 'Cash',
        amountPaise: 100,
        gstPaise: 18,
        ourGstin: null,
        vendorGstin: null,
      }),
    );
    expect(file).toContain('<NARRATION>Nuts &amp; &lt;bolts&gt; </NARRATION>');
    expect(file).not.toContain('Input CGST');
    expect(vendorLedger('Cash').name).toBe('Cash (vendor)');
  });
});
