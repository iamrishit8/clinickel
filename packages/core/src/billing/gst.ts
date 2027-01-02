/**
 * The figures of a GST return, added up from bills and credit notes. A clinic supplies patients
 * where it stands, so every supply is to a consumer within one state. The figures are for an
 * accountant to check and file: nothing is sent to the government from here.
 */
import type { GstCodeRow, GstDocumentRow, GstRate, GstRateRow } from '@clinickel/contracts';
import type { BillLine } from './tax.ts';

export interface ReportedBill {
  lines: readonly BillLine[];
  /** A credit note takes back all the bill charged, on the day of the note. */
  creditNote: boolean;
}

const NONE = { taxablePaise: 0, cgstPaise: 0, sgstPaise: 0 };

export function gstSupplies(entries: readonly ReportedBill[]) {
  const rates = new Map<GstRate, GstRateRow>();
  const codes = new Map<string, GstCodeRow>();
  let exemptPaise = 0;
  let nilPaise = 0;
  for (const { lines, creditNote } of entries) {
    const sign = creditNote ? -1 : 1;
    for (const line of lines) {
      const amounts = {
        taxablePaise: sign * line.taxablePaise,
        cgstPaise: sign * line.cgstPaise,
        sgstPaise: sign * line.sgstPaise,
      };
      const add = <Row extends typeof NONE>(row: Row): Row => ({
        ...row,
        taxablePaise: row.taxablePaise + amounts.taxablePaise,
        cgstPaise: row.cgstPaise + amounts.cgstPaise,
        sgstPaise: row.sgstPaise + amounts.sgstPaise,
      });
      const { gstRate, taxCode } = line;
      if (gstRate === null) exemptPaise += sign * line.amountPaise;
      else if (gstRate === 0) nilPaise += sign * line.amountPaise;
      else rates.set(gstRate, add(rates.get(gstRate) ?? { gstRate, ...NONE }));

      const key = `${taxCode ?? ''}:${gstRate ?? 'exempt'}`;
      const row = codes.get(key) ?? { taxCode, gstRate, quantity: 0, totalPaise: 0, ...NONE };
      codes.set(
        key,
        add({
          ...row,
          quantity: row.quantity + sign * line.quantity,
          totalPaise: row.totalPaise + sign * line.amountPaise,
        }),
      );
    }
  }
  return {
    rates: [...rates.values()].sort((a, b) => a.gstRate - b.gstRate),
    exemptPaise,
    nilPaise,
    codes: [...codes.values()].sort(
      (a, b) =>
        (a.taxCode ?? '').localeCompare(b.taxCode ?? '') || (a.gstRate ?? -1) - (b.gstRate ?? -1),
    ),
  };
}

/** The first and last number of each series issued, as a return lists the documents. */
export function gstDocuments(
  issued: readonly {
    kind: GstDocumentRow['kind'];
    series: string;
    sequence: number;
    number: string;
  }[],
): GstDocumentRow[] {
  // By financial year too: each starts its numbers again.
  const series = new Map<string, (typeof issued)[number][]>();
  for (const one of issued) {
    const key = `${one.kind} ${one.number.slice(0, one.number.lastIndexOf('-'))}`;
    series.set(key, [...(series.get(key) ?? []), one]);
  }
  return [...series.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([, rows]) => {
      const ordered = [...rows].sort((a, b) => a.sequence - b.sequence);
      const first = ordered[0];
      const last = ordered.at(-1);
      if (!first || !last) return [];
      const { kind, series: name } = first;
      return [{ kind, series: name, from: first.number, to: last.number, count: ordered.length }];
    });
}

/** A vendor in another state charges IGST: a GSTIN starts with its state's code. */
export const isInterState = (ourGstin: string, vendorGstin: string) =>
  ourGstin.slice(0, 2) !== vendorGstin.slice(0, 2);
