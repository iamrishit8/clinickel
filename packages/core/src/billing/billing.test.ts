import { describe, expect, it } from 'vitest';
import { gstinCheckCharacter, isGstin } from './gstin.ts';
import { billNumber, billSeries, financialYear } from './number.ts';
import { billDocument, billLine, billTotals, type Charge } from './tax.ts';

const charge = (unitPricePaise: number, gstRate: Charge['gstRate'], quantity = 1): Charge => ({
  description: 'Item',
  taxCode: null,
  quantity,
  unitPricePaise,
  gstRate,
});

describe('GST inside a price', () => {
  it('splits it into equal halves', () => {
    expect(billLine(charge(118_000, 18), true)).toMatchObject({
      amountPaise: 118_000,
      taxablePaise: 100_000,
      cgstPaise: 9_000,
      sgstPaise: 9_000,
    });
  });

  it('charges none on exempt items, or without a registration', () => {
    for (const line of [
      billLine(charge(50_000, null), true),
      billLine(charge(50_000, 18), false),
    ]) {
      expect(line).toMatchObject({ gstRate: null, taxablePaise: 50_000, cgstPaise: 0 });
    }
  });

  it('never gains or loses a paisa, whatever the amounts', () => {
    let seed = 7;
    const random = (below: number) => (seed = (seed * 48_271) % 2_147_483_647) % below;
    for (let round = 0; round < 500; round++) {
      const rate = ([null, 0, 5, 18, 40] as const)[random(5)] ?? null;
      const lines = Array.from({ length: 1 + random(8) }, () =>
        billLine(charge(random(10_000_000), rate, 1 + random(99)), true),
      );
      const totals = billTotals(lines);
      expect(totals.taxablePaise + totals.cgstPaise + totals.sgstPaise).toBe(totals.totalPaise);
      expect(totals.cgstPaise).toBe(totals.sgstPaise);
      expect(totals.totalPaise).toBe(
        lines.reduce((sum, line) => sum + line.unitPricePaise * line.quantity, 0),
      );
    }
  });

  it('names the paper by what is on it', () => {
    const taxed = billLine(charge(100, 5), true);
    const exempt = billLine(charge(100, null), true);
    const nil = billLine(charge(100, 0), true);
    expect(billDocument([taxed], true)).toBe('tax-invoice');
    expect(billDocument([exempt, nil], true)).toBe('bill-of-supply');
    expect(billDocument([taxed, exempt], true)).toBe('invoice-cum-bill-of-supply');
    expect(billDocument([exempt], false)).toBe('bill');
  });
});

describe('GSTIN', () => {
  it('accepts only a well-formed number with its check character', () => {
    const first14 = '27AAPFU0939F1Z';
    expect(gstinCheckCharacter(first14)).toBe('V');
    expect(isGstin(`${first14}V`)).toBe(true);
    expect(isGstin(`${first14}W`)).toBe(false);
    expect(isGstin('27AAPFU0939F1ZV '.slice(1))).toBe(false);
  });
});

describe('bill numbers', () => {
  it('runs by financial year, April to March', () => {
    expect(financialYear('2027-03-31')).toBe('2627');
    expect(financialYear('2027-04-01')).toBe('2728');
    expect(financialYear('2099-05-01')).toBe('9900');
  });

  it('is apart for hub and cloud, and fits what GST allows', () => {
    const branch = '019b76da-a800-7000-8000-00000000d3b1';
    const hub = billSeries(branch, 'H');
    expect(hub).not.toBe(billSeries(branch, 'C'));
    expect(billNumber(hub, '2627', 1)).toMatch(/^[0-9A-Z]{2}H\/2627-00001$/);
    expect(billNumber(hub, '2627', 99_999).length).toBeLessThanOrEqual(16);
  });
});
