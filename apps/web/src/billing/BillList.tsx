/** Issued bills, each opening to what was billed and the tax inside it. */
import type { Bill } from '@clinickel/contracts';
import { formatDateTime, formatMoney, formatNumber } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { patientHref } from '../shell/routes.ts';

function Detail({ bill }: { bill: Bill }) {
  const { locale, t } = useI18n();
  const words = t.billing;
  const money = (paise: number) => formatMoney(locale, paise);
  const sums = [
    ...(bill.cgstPaise > 0
      ? [
          [words.taxable, bill.taxablePaise],
          [words.cgst, bill.cgstPaise],
          [words.sgst, bill.sgstPaise],
        ]
      : []),
    [words.total, bill.totalPaise],
  ] as [string, number][];
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-2">
      <p className="text-muted">
        {words.documents[bill.document]} · {formatDateTime(locale, new Date(bill.issuedAt))} ·{' '}
        {bill.sheet.branch.name}
        {bill.sheet.gstin && ` · GSTIN ${bill.sheet.gstin}`}
      </p>
      <ul className="flex flex-col gap-1">
        {bill.lines.map((line, index) => (
          <li key={index} className="flex justify-between gap-3">
            <span className="min-w-0">
              <span className="ck-user-text">{line.description}</span>
              <span className="block text-muted">
                {formatNumber(locale, line.quantity)} × {money(line.unitPricePaise)}
                {' · '}
                {line.gstRate === null ? words.exempt : words.taxNote(String(line.gstRate))}
                {line.taxCode && ` · ${line.taxCode}`}
              </span>
            </span>
            <span className="shrink-0">{money(line.amountPaise)}</span>
          </li>
        ))}
      </ul>
      <dl className="flex flex-col gap-1">
        {sums.map(([label, paise]) => (
          <div key={label} className="flex justify-between gap-3">
            <dt>{label}</dt>
            <dd>{money(paise)}</dd>
          </div>
        ))}
      </dl>
      {bill.issuedBy && <p className="text-muted">{words.by(bill.issuedBy)}</p>}
    </div>
  );
}

export function BillList({
  bills,
  label,
  /** Where the list spans patients, each bill links to theirs. */
  named = false,
}: {
  bills: readonly Bill[];
  label: string;
  named?: boolean;
}) {
  const { locale, t } = useI18n();
  return (
    <ul aria-label={label} className="flex flex-col gap-2">
      {bills.map((bill) => (
        <li key={bill.id} className="rounded-lg border border-border bg-surface p-3">
          <details>
            <summary className="flex min-h-control cursor-pointer flex-wrap items-center justify-between gap-x-3">
              <span className="font-medium">{bill.number}</span>
              {named && <span className="ck-user-text">{bill.sheet.patientName}</span>}
              <span>{formatMoney(locale, bill.totalPaise)}</span>
            </summary>
            {named && (
              <p className="pb-2">
                <a className="underline" href={patientHref(bill.patientId)}>
                  {t.billing.openPatient}
                </a>
              </p>
            )}
            <Detail bill={bill} />
          </details>
        </li>
      ))}
    </ul>
  );
}
