/** GST reports for a period, and the files taken to the GST portal's accountant and to Tally. */
import { z } from 'zod';
import type { GstRate } from './billing.ts';

/** A financial year at most. */
export const MAX_REPORT_DAYS = 366;

const period = z.strictObject({
  from: z.iso.date(),
  to: z.iso.date(),
  /** Absent means the first registration. A return is filed for one GSTIN at a time. */
  gstin: z.string().length(15).optional(),
});

const inOrder = ({ from, to }: { from: string; to: string }) => {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  return days >= 0 && days < MAX_REPORT_DAYS;
};

export const gstReportInput = period.refine(inOrder);

export const BOOK_FILES = [
  'rates',
  'hsn',
  'documents',
  'input-tax',
  'tally-ledgers',
  'tally-vouchers',
] as const;
export type BookFileKind = (typeof BOOK_FILES)[number];

export const bookFileInput = period.extend({ file: z.enum(BOOK_FILES) }).refine(inOrder);

export interface BookFile {
  filename: string;
  mediaType: 'text/csv' | 'application/xml';
  content: string;
}

export interface GstAmounts {
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
}

/** Supplies to patients at one rate, less what credit notes took back. */
export type GstRateRow = GstAmounts & { gstRate: GstRate };

/** By HSN or SAC code and rate. A null rate is exempt. */
export type GstCodeRow = GstAmounts & {
  taxCode: string | null;
  gstRate: GstRate | null;
  quantity: number;
  totalPaise: number;
};

/** One numbering series used in the period. */
export interface GstDocumentRow {
  kind: 'bill' | 'credit-note';
  series: string;
  from: string;
  to: string;
  count: number;
}

export interface InputTaxRow {
  billDate: string;
  vendorName: string;
  vendorGstin: string;
  billNumber: string | null;
  amountPaise: number;
  gstPaise: number;
  /** The vendor is registered in another state, so the tax is IGST. */
  interState: boolean;
}

export interface GstReport {
  today: string;
  from: string;
  to: string;
  /** Registrations with a branch the reader works at. */
  registrations: { gstin: string; branches: string[] }[];
  /** The registration reported on; null where the clinic has none. */
  gstin: string | null;
  /** The reader works at only some branches of this registration, so the figures are part. */
  partial: boolean;
  rates: GstRateRow[];
  /** Sold without tax: exempt, and rated at 0%. */
  exemptPaise: number;
  nilPaise: number;
  codes: GstCodeRow[];
  documents: GstDocumentRow[];
  inputTax: InputTaxRow[];
  /** Tax on expenses left out above because the vendor's GSTIN is not recorded. */
  taxWithoutGstinPaise: number;
  /** Billed by branches with no GSTIN: in no return. */
  unregisteredPaise: number;
}
