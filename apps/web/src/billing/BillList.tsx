/** Issued bills, each opening to what was billed and the tax inside it. */
import type { Bill } from '@clinickel/contracts';
import { BILLING_PERMISSIONS, type StaffRole } from '@clinickel/core';
import { formatDateTime, formatMoney, formatNumber } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import { useState } from 'react';
import { allows } from '../patients/allows.ts';
import { patientHref } from '../shell/routes.ts';
import { PaymentForm } from './PaymentForm.tsx';
import { PaymentList } from './PaymentList.tsx';
import { PrintButtons } from './print/PrintButtons.tsx';
import { useBillPrinter } from './print/useBillPrinter.tsx';
import { ReasonForm } from './ReasonForm.tsx';

function Standing({ bill }: { bill: Bill }) {
  const { locale, t } = useI18n();
  const words = t.payments;
  const { duePaise, toVerifyPaise, overpaidPaise } = bill.standing;
  const money = (paise: number) => formatMoney(locale, paise);
  const cancelled = bill.creditNote !== null;
  return (
    <span
      className={
        cancelled || duePaise || toVerifyPaise || overpaidPaise ? 'text-warning' : 'text-muted'
      }
    >
      {[
        cancelled ? t.billing.cancelled : duePaise > 0 ? words.due(money(duePaise)) : words.paid,
        toVerifyPaise > 0 ? words.toVerify(money(toVerifyPaise)) : null,
        overpaidPaise > 0 ? words.overpaid(money(overpaidPaise)) : null,
      ]
        .filter(Boolean)
        .join(' · ')}
    </span>
  );
}

function Actions({
  bill,
  roles,
  onDone,
  onChanged,
}: {
  bill: Bill;
  roles: readonly StaffRole[];
  /** What was just done, to be said above the list: the bill may leave it. */
  onDone: (message: string | undefined) => void;
  onChanged: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.payments;
  const money = (paise: number) => formatMoney(locale, paise);
  const [doing, setDoing] = useState<'pay' | 'cancel'>();
  const { duePaise, advanceUsedPaise } = bill.standing;
  const start = (what: 'pay' | 'cancel') => {
    onDone(undefined);
    setDoing(what);
  };
  const done = (message: string) => {
    setDoing(undefined);
    onDone(message);
    onChanged();
  };
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-2">
      {advanceUsedPaise > 0 && <p>{words.usedAdvance(money(advanceUsedPaise))}</p>}
      <PaymentList
        payments={bill.payments}
        label={words.paymentsOn(bill.number)}
        roles={roles}
        onChanged={onChanged}
      />
      {doing === 'pay' && duePaise > 0 ? (
        <PaymentForm
          patient={{ id: bill.patientId, fullName: bill.sheet.patientName }}
          bill={{ id: bill.id, number: bill.number, branchId: bill.branchId, duePaise }}
          onDone={done}
          onDiscard={() => setDoing(undefined)}
        />
      ) : doing === 'cancel' && !bill.creditNote ? (
        <ReasonForm<{ number: string; heldPaise: number }>
          title={t.billing.cancelTitle(bill.number)}
          help={t.billing.cancelHelp}
          confirm={t.billing.cancelConfirm}
          path="/api/billing/cancel"
          body={{ billId: bill.id }}
          onDone={({ number, heldPaise }) =>
            done(
              [
                t.billing.billCancelled(bill.number, number),
                heldPaise > 0 ? t.billing.cancelledHeld(money(heldPaise)) : null,
              ]
                .filter(Boolean)
                .join(' '),
            )
          }
          onDiscard={() => setDoing(undefined)}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          {duePaise > 0 && allows(roles, BILLING_PERMISSIONS.takePayments) && (
            <Button variant="primary" onClick={() => start('pay')}>
              {words.takePayment}
            </Button>
          )}
          {!bill.creditNote && allows(roles, BILLING_PERMISSIONS.cancelBills) && (
            <Button variant="quiet" onClick={() => start('cancel')}>
              {t.billing.cancelBill}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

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
                {line.discountPaise !== undefined &&
                  ` · ${t.discounts.off(money(line.discountPaise))}`}
              </span>
            </span>
            <span className="shrink-0">{money(line.amountPaise)}</span>
          </li>
        ))}
      </ul>
      {bill.discountPaise > 0 && (
        <p className="ck-user-text">
          {[
            t.discounts.given(money(bill.discountPaise)),
            bill.discountReason && t.discounts.because(bill.discountReason),
            bill.discountApprovedBy && t.discounts.answeredBy(bill.discountApprovedBy),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      <dl className="flex flex-col gap-1">
        {sums.map(([label, paise]) => (
          <div key={label} className="flex justify-between gap-3">
            <dt>{label}</dt>
            <dd>{money(paise)}</dd>
          </div>
        ))}
      </dl>
      {bill.issuedBy && <p className="text-muted">{words.by(bill.issuedBy)}</p>}
      {bill.creditNote && (
        <p className="text-warning">
          {words.creditNote(
            bill.creditNote.number,
            formatDateTime(locale, new Date(bill.creditNote.issuedAt)),
          )}
          {[bill.creditNote.issuedBy, bill.creditNote.reason]
            .filter(Boolean)
            .map((part) => ` · ${part ?? ''}`)}
        </p>
      )}
    </div>
  );
}

export function BillList({
  bills,
  label,
  /** Where the list spans patients, each bill links to theirs. */
  named = false,
  roles,
  onChanged,
  open,
}: {
  bills: readonly Bill[];
  label: string;
  named?: boolean;
  roles: readonly StaffRole[];
  onChanged: () => void;
  /** The number of a bill to show opened, such as one just issued. */
  open?: string | undefined;
}) {
  const { locale, t } = useI18n();
  const [done, setDone] = useState<string>();
  const { print, sheet } = useBillPrinter(bills.length > 0);
  return (
    <>
      {sheet}
      {done && <p role="status">{done}</p>}
      <ul aria-label={label} className="flex flex-col gap-2">
        {bills.map((bill) => (
          <li key={bill.id} className="rounded-lg border border-border bg-surface p-3">
            <details open={bill.number === open || undefined}>
              <summary className="flex min-h-control cursor-pointer flex-wrap items-center justify-between gap-x-3">
                <span className="font-medium">{bill.number}</span>
                {named && <span className="ck-user-text">{bill.sheet.patientName}</span>}
                <span>{formatMoney(locale, bill.totalPaise)}</span>
                <Standing bill={bill} />
              </summary>
              {named && (
                <p className="pb-2">
                  <a className="underline" href={patientHref(bill.patientId)}>
                    {t.billing.openPatient}
                  </a>
                </p>
              )}
              <Detail bill={bill} />
              <div className="pt-2">
                <PrintButtons bill={bill} onPrint={print} />
              </div>
              <div className="pt-2">
                <Actions bill={bill} roles={roles} onDone={setDone} onChanged={onChanged} />
              </div>
            </details>
          </li>
        ))}
      </ul>
    </>
  );
}
