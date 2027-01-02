/**
 * GST on a clinic's bill. Prices include the tax, so the total is always what the price list said,
 * and the tax is worked out from within it. A clinic serves patients where it stands, so the
 * supply is within one state: half the tax is central (CGST), half the state's (SGST).
 */
import type { BillDocument, BillLine, BillTotals, GstRate } from '@clinickel/contracts';
import { shareDiscount } from './discount.ts';

export interface Charge {
  description: string;
  taxCode: string | null;
  quantity: number;
  unitPricePaise: number;
  /** Null: exempt. */
  gstRate: GstRate | null;
}

/**
 * `registered`: whether the branch billing has a GSTIN. Without one no GST may be charged.
 * A discount given on the bill reduces what is taxed.
 */
export function billLine(charge: Charge, registered: boolean, discountPaise = 0): BillLine {
  const gstRate = registered ? charge.gstRate : null;
  const amountPaise = charge.unitPricePaise * charge.quantity - discountPaise;
  const rate = gstRate ?? 0;
  // Each half is rounded on its own, so the two are always equal.
  const half = Math.round((amountPaise * rate) / (2 * (100 + rate)));
  return {
    ...charge,
    gstRate,
    ...(discountPaise > 0 && { discountPaise }),
    amountPaise,
    taxablePaise: amountPaise - 2 * half,
    cgstPaise: half,
    sgstPaise: half,
  };
}

/** The lines of a bill, with a discount on the whole of it spread over them. */
export function billLines(
  charges: readonly Charge[],
  registered: boolean,
  discountPaise = 0,
): BillLine[] {
  const shares = shareDiscount(
    charges.map((charge) => charge.unitPricePaise * charge.quantity),
    discountPaise,
  );
  return charges.map((charge, index) => billLine(charge, registered, shares[index]));
}

export function billTotals(lines: readonly BillLine[]): BillTotals {
  const sum = (pick: (line: BillLine) => number) =>
    lines.reduce((total, line) => total + pick(line), 0);
  return {
    totalPaise: sum((line) => line.amountPaise),
    taxablePaise: sum((line) => line.taxablePaise),
    cgstPaise: sum((line) => line.cgstPaise),
    sgstPaise: sum((line) => line.sgstPaise),
  };
}

export function billDocument(lines: readonly BillLine[], registered: boolean): BillDocument {
  if (!registered) return 'bill';
  // Nil-rated goods, like exempt ones, go on a bill of supply.
  const taxed = lines.filter((line) => (line.gstRate ?? 0) > 0).length;
  if (taxed === 0) return 'bill-of-supply';
  return taxed === lines.length ? 'tax-invoice' : 'invoice-cum-bill-of-supply';
}

export type { BillDocument, BillLine, BillSheet, GstRate, ServiceKind } from '@clinickel/contracts';
