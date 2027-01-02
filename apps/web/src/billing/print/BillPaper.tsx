/**
 * A bill or credit note on A4, carrying what a GST invoice must: the supplier, number and date,
 * the patient, each item with its code, rate and tax, and a place to sign.
 */
import type { BillLine, BillSheet } from '@clinickel/contracts';
import { amountInWords, billTotals } from '@clinickel/core';
import { formatMoney, formatNumber, messages } from '@clinickel/i18n';
import type { ReactNode } from 'react';
import { ClinicHead, type Decoration } from './ClinicHead.tsx';

const money = (paise: number) => formatMoney('en', paise);
const number = (value: number) => formatNumber('en', value);

interface Column {
  label: string;
  of: (line: BillLine) => ReactNode;
  total?: string | undefined;
  left?: boolean;
}

/** Only the columns this bill has something to say in. */
function columns(lines: readonly BillLine[]): Column[] {
  const words = messages.en.billing;
  const paper = words.paper;
  const totals = billTotals(lines);
  const coded = lines.some((line) => line.taxCode !== null);
  const discount = lines.reduce((sum, line) => sum + (line.discountPaise ?? 0), 0);
  const taxed = totals.cgstPaise > 0;
  const half = (line: BillLine, paise: number) =>
    line.gstRate === null ? words.exempt : `${money(paise)} (${number(line.gstRate / 2)}%)`;
  return [
    { label: paper.item, of: (line) => line.description, left: true },
    ...(coded ? [{ label: paper.code, of: (line: BillLine) => line.taxCode, left: true }] : []),
    { label: paper.quantity, of: (line) => number(line.quantity) },
    { label: paper.rate, of: (line) => money(line.unitPricePaise) },
    ...(discount > 0
      ? [
          {
            label: paper.discount,
            of: (line: BillLine) => money(line.discountPaise ?? 0),
            total: money(discount),
          },
        ]
      : []),
    ...(taxed
      ? [
          {
            label: words.taxable,
            of: (line: BillLine) => money(line.taxablePaise),
            total: money(totals.taxablePaise),
          },
          {
            label: words.cgst,
            of: (line: BillLine) => half(line, line.cgstPaise),
            total: money(totals.cgstPaise),
          },
          {
            label: words.sgst,
            of: (line: BillLine) => half(line, line.sgstPaise),
            total: money(totals.sgstPaise),
          },
        ]
      : []),
    { label: paper.amount, of: (line) => money(line.amountPaise), total: money(totals.totalPaise) },
  ];
}

export function BillPaper({
  sheet,
  decoration,
  title,
  number: billNumber,
  date,
  lines,
  children,
  className = '',
}: {
  sheet: BillSheet;
  decoration?: Decoration | undefined;
  /** What the paper calls itself. */
  title: string;
  number: string;
  /** Already written out. */
  date: string;
  lines: readonly BillLine[];
  /** What follows the items: payments, or what a credit note takes back. */
  children?: ReactNode;
  className?: string;
}) {
  const paper = messages.en.billing.paper;
  const shown = columns(lines);
  const total = billTotals(lines).totalPaise;
  const align = (column: Column) => (column.left ? 'pr-2 text-left' : 'pl-2 text-right');
  return (
    <article className={`ck-user-text p-6 ${className}`} lang="en">
      <ClinicHead sheet={sheet} decoration={decoration} />
      <h1 className="pt-3 text-center text-heading">{title}</h1>
      <div className="flex justify-between gap-6 py-3">
        <p>
          {paper.patient}: <span className="font-medium">{sheet.patientName}</span>
        </p>
        <p className="text-right">
          {paper.number}: <span className="font-medium">{billNumber}</span>
          <br />
          {paper.date}: {date}
        </p>
      </div>
      <table className="w-full">
        <thead>
          <tr className="border-b border-black align-bottom">
            {shown.map((column) => (
              <th key={column.label} className={align(column)}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map((line, index) => (
            <tr key={index} className="break-inside-avoid align-top">
              {shown.map((column) => (
                <td key={column.label} className={align(column)}>
                  {column.of(line)}
                </td>
              ))}
            </tr>
          ))}
          <tr className="border-y border-black font-medium">
            {shown.map((column, index) => (
              <td key={column.label} className={align(column)}>
                {index === 0 ? paper.total : column.total}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      <p className="pt-2">{amountInWords(total)}</p>
      {/* Every supply is to a patient where the clinic stands. */}
      {sheet.gstin && <p>{paper.supply(sheet.branch.state)}</p>}
      {children}
      <div className="flex break-inside-avoid justify-end pt-12">
        <p className="min-w-56 border-t border-black pt-1 text-center">
          {paper.signatory(sheet.clinicName)}
        </p>
      </div>
    </article>
  );
}
