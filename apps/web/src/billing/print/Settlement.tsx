/**
 * How a bill has been paid, as far as this screen knows. Money not yet seen in the bank is said
 * to be unverified, and entries that do not count are left off.
 */
import type { Bill } from '@clinickel/contracts';
import { countsAsMoney } from '@clinickel/core';
import { formatDate, formatMoney, messages } from '@clinickel/i18n';

const money = (paise: number) => formatMoney('en', paise);

export function Settlement({ bill }: { bill: Bill }) {
  const t = messages.en;
  const { paper } = t.billing;
  const { paidPaise, advanceUsedPaise, duePaise, overpaidPaise } = bill.standing;
  const cancelled = bill.creditNote;
  return (
    <div className="break-inside-avoid pt-2">
      {bill.payments
        .filter((payment) => countsAsMoney(payment.state))
        .map((payment) => (
          <p key={payment.id} className="flex flex-wrap justify-between gap-x-2">
            <span>
              {[
                t.payments.ways[payment.method],
                formatDate('en', payment.date),
                payment.reference,
                payment.state === 'to-verify' ? paper.unverified : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <span>{money(payment.amountPaise)}</span>
          </p>
        ))}
      {advanceUsedPaise > 0 && (
        <p className="flex justify-between gap-2">
          <span>{paper.fromAdvance}</span>
          <span>{money(advanceUsedPaise)}</span>
        </p>
      )}
      <p className="flex justify-between gap-2">
        <span>{paper.received}</span>
        <span>{money(paidPaise)}</span>
      </p>
      {cancelled ? (
        <p className="border-2 border-black p-1 text-center font-medium">
          {paper.cancelled(cancelled.number, formatDate('en', cancelled.date))}
        </p>
      ) : (
        <>
          <p className="flex justify-between gap-2 font-medium">
            <span>{paper.due}</span>
            <span>{money(duePaise)}</span>
          </p>
          {overpaidPaise > 0 && (
            <p className="flex justify-between gap-2">
              <span>{paper.excess}</span>
              <span>{money(overpaidPaise)}</span>
            </p>
          )}
        </>
      )}
    </div>
  );
}
