/**
 * A bill or credit note for a thermal printer: one column that fits 80 mm paper and narrows to
 * 58 mm. Tax is summed by rate below the items.
 */
import type { BillLine, BillSheet } from '@clinickel/contracts';
import { billTotals, gstSupplies } from '@clinickel/core';
import { formatMoney, formatNumber, messages } from '@clinickel/i18n';
import type { ReactNode } from 'react';
import { ClinicHead, type Decoration } from './ClinicHead.tsx';

const money = (paise: number) => formatMoney('en', paise);

export function Receipt({
  sheet,
  decoration,
  title,
  number,
  date,
  lines,
  children,
}: {
  sheet: BillSheet;
  decoration?: Decoration | undefined;
  title: string;
  number: string;
  date: string;
  lines: readonly BillLine[];
  children?: ReactNode;
}) {
  const words = messages.en.billing;
  const { paper } = words;
  const totals = billTotals(lines);
  const { rates } = gstSupplies([{ lines, creditNote: false }]);
  return (
    <article className="ck-user-text mx-auto flex max-w-[72mm] flex-col gap-2 p-2" lang="en">
      <ClinicHead sheet={sheet} decoration={decoration} centred />
      <h1 className="text-center font-medium">{title}</h1>
      <div>
        <p>
          {paper.number}: {number}
        </p>
        <p>
          {paper.date}: {date}
        </p>
        <p>
          {paper.patient}: {sheet.patientName}
        </p>
      </div>
      <ul className="border-y border-black py-1">
        {lines.map((line, index) => (
          <li key={index} className="break-inside-avoid py-1">
            <p>{line.description}</p>
            <p className="flex justify-between gap-2">
              <span>
                {formatNumber('en', line.quantity)} × {money(line.unitPricePaise)}
                {line.discountPaise !== undefined &&
                  ` · ${words.paper.less(money(line.discountPaise))}`}
              </span>
              <span>{money(line.amountPaise)}</span>
            </p>
            {sheet.gstin && (
              <p>
                {[
                  line.taxCode,
                  line.gstRate === null ? words.exempt : words.taxNote(String(line.gstRate)),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          </li>
        ))}
      </ul>
      <p className="flex justify-between gap-2 font-medium">
        <span>{paper.total}</span>
        <span>{money(totals.totalPaise)}</span>
      </p>
      {rates.length > 0 && (
        <ul>
          {rates.map((row) => (
            <li key={row.gstRate}>
              {paper.rateRow(
                String(row.gstRate),
                money(row.taxablePaise),
                money(row.cgstPaise),
                money(row.sgstPaise),
              )}
            </li>
          ))}
        </ul>
      )}
      {sheet.gstin && <p>{paper.supply(sheet.branch.state)}</p>}
      {children}
    </article>
  );
}
