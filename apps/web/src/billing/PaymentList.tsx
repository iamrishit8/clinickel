/** Money taken, and saying whether UPI money reached the bank. */
import type { Payment } from '@clinickel/contracts';
import { BILLING_PERMISSIONS, type StaffRole } from '@clinickel/core';
import { formatDateTime, formatMoney } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import { useState } from 'react';
import { allows } from '../patients/allows.ts';
import { useSave } from '../setup/useSave.ts';
import { patientHref } from '../shell/routes.ts';
import { ReasonForm } from './ReasonForm.tsx';

export function PaymentList({
  payments,
  label,
  roles,
  onChanged,
  named = false,
}: {
  payments: readonly Payment[];
  label: string;
  roles: readonly StaffRole[];
  onChanged: () => void;
  /** Where the list spans patients, each names and links to theirs. */
  named?: boolean;
}) {
  const { locale, t } = useI18n();
  const words = t.payments;
  const { pending, error, save } = useSave(onChanged);
  const mayCheck = allows(roles, BILLING_PERMISSIONS.checkPayments);
  const mayStrike = allows(roles, BILLING_PERMISSIONS.strikePayments);
  /** The payment being struck off. */
  const [striking, setStriking] = useState<string>();

  return (
    <>
      <ul aria-label={label} className="flex flex-col gap-2">
        {payments.map((one) => {
          const amount = formatMoney(locale, one.amountPaise);
          const check = (received: boolean) =>
            void save('/api/billing/payment-check', { paymentId: one.id, received });
          return (
            <li key={one.id} className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p>
                  <span className="font-medium">
                    {words.ways[one.method]} {amount}
                  </span>
                  {one.state !== 'received' && (
                    <span className="text-warning"> · {words.states[one.state]}</span>
                  )}
                </p>
                <p className="text-muted">
                  {named && one.patientName && (
                    <>
                      <a className="ck-user-text underline" href={patientHref(one.patientId)}>
                        {one.patientName}
                      </a>
                      {' · '}
                    </>
                  )}
                  {[
                    named ? (one.billNumber ?? words.advance) : null,
                    formatDateTime(locale, new Date(one.receivedAt)),
                    one.reference,
                    one.receivedBy,
                    one.struckReason,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              {mayCheck && one.state === 'to-verify' && (
                <div className="flex flex-wrap gap-2">
                  <Button
                    disabled={pending}
                    aria-label={words.arrivedNamed(amount)}
                    onClick={() => check(true)}
                  >
                    {words.arrived}
                  </Button>
                  <Button
                    variant="quiet"
                    disabled={pending}
                    aria-label={words.notArrivedNamed(amount)}
                    onClick={() => check(false)}
                  >
                    {words.notArrived}
                  </Button>
                </div>
              )}
              {mayStrike && one.mayStrike && striking !== one.id && (
                <Button
                  variant="quiet"
                  aria-label={words.strikeNamed(amount)}
                  onClick={() => setStriking(one.id)}
                >
                  {words.strike}
                </Button>
              )}
              {mayStrike && one.mayStrike && striking === one.id && (
                <ReasonForm
                  title={words.strikeTitle(amount)}
                  help={words.strikeHelp}
                  confirm={words.strikeConfirm}
                  path="/api/billing/strike"
                  body={{ paymentId: one.id }}
                  onDone={() => {
                    setStriking(undefined);
                    onChanged();
                  }}
                  onDiscard={() => setStriking(undefined)}
                />
              )}
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
    </>
  );
}
