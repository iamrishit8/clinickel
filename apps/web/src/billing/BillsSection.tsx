/** A patient's bills, and raising one, on their page. */
import type { PatientBills, PatientSummary } from '@clinickel/contracts';
import { BILLING_PERMISSIONS, type StaffRole } from '@clinickel/core';
import { formatMoney } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import { useState } from 'react';
import { allows } from '../patients/allows.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import { BillForm } from './BillForm.tsx';
import { BillList } from './BillList.tsx';
import { PaymentForm } from './PaymentForm.tsx';
import { PaymentList } from './PaymentList.tsx';
import { RefundForm } from './RefundForm.tsx';
import { RefundList } from './RefundList.tsx';

export function BillsSection({
  patient,
  roles,
}: {
  patient: PatientSummary;
  roles: readonly StaffRole[];
}) {
  const { locale, t } = useI18n();
  const words = t.billing;
  const { answer, problem, refresh } = useAnswer<PatientBills>('/api/billing/patient', {
    patientId: patient.id,
  });
  const [writing, setWriting] = useState(false);
  const [issued, setIssued] = useState<string>();
  const [asked, setAsked] = useState(false);
  const [moving, setMoving] = useState<'take' | 'give'>();
  const [taken, setTaken] = useState<string>();
  const move = (what: 'take' | 'give') => {
    setTaken(undefined);
    setMoving(what);
  };
  const moved = (message: string) => {
    setMoving(undefined);
    setTaken(message);
    refresh();
  };

  return (
    <section aria-label={words.bills} className="flex flex-col gap-3">
      <h2 className="text-heading">{words.bills}</h2>
      {!answer && (
        <p className={problem ? 'text-warning' : 'text-muted'}>
          {problem === 'unreachable' ? words.needsHub : problem ? words.loadFailed : t.ui.loading}
        </p>
      )}
      {issued && <p role="status">{words.issued(issued)}</p>}
      {asked && <p role="status">{t.discounts.sent}</p>}
      {writing ? (
        <BillForm
          patient={patient}
          onIssued={(number) => {
            setWriting(false);
            setIssued(number);
            refresh();
          }}
          onAsked={() => {
            setWriting(false);
            setAsked(true);
          }}
          onDiscard={() => setWriting(false)}
        />
      ) : (
        answer &&
        allows(roles, BILLING_PERMISSIONS.issueBills) && (
          <Button
            className="self-start"
            onClick={() => {
              setIssued(undefined);
              setAsked(false);
              setWriting(true);
            }}
          >
            {words.newBill}
          </Button>
        )
      )}
      {answer &&
        (answer.bills.length === 0 ? (
          <p className="text-muted">{words.nonePatient}</p>
        ) : (
          <BillList
            bills={answer.bills}
            label={words.bills}
            roles={roles}
            onChanged={refresh}
            open={issued}
          />
        ))}
      {answer && (
        <>
          <p className={answer.advanceHeldPaise < 0 ? 'text-warning' : 'font-medium'}>
            {t.payments.advanceHeld(formatMoney(locale, answer.advanceHeldPaise))}
          </p>
          {answer.advances.length > 0 && (
            <PaymentList
              payments={answer.advances}
              label={t.payments.advances}
              roles={roles}
              onChanged={refresh}
            />
          )}
          {answer.advanceHeldPaise < 0 && (
            <p className="text-warning">
              {t.payments.owedAdvance(formatMoney(locale, -answer.advanceHeldPaise))}
            </p>
          )}
          {answer.advanceHeldPaise > answer.refundablePaise && (
            <p className="text-muted">
              {t.payments.notYetSeen(
                formatMoney(locale, answer.advanceHeldPaise - answer.refundablePaise),
              )}
            </p>
          )}
          {taken && <p role="status">{taken}</p>}
          {moving === 'take' ? (
            <PaymentForm patient={patient} onDone={moved} onDiscard={() => setMoving(undefined)} />
          ) : moving === 'give' ? (
            <RefundForm
              patient={patient}
              refundablePaise={answer.refundablePaise}
              onDone={moved}
              onDiscard={() => setMoving(undefined)}
            />
          ) : (
            <div className="flex flex-wrap gap-2">
              {allows(roles, BILLING_PERMISSIONS.takePayments) && (
                <Button onClick={() => move('take')}>{t.payments.takeAdvance}</Button>
              )}
              {answer.refundablePaise > 0 && allows(roles, BILLING_PERMISSIONS.refundMoney) && (
                <Button onClick={() => move('give')}>{t.payments.giveBack}</Button>
              )}
            </div>
          )}
          {answer.refunds.length > 0 && (
            <>
              <h3 className="font-medium">{t.payments.refunds}</h3>
              <RefundList refunds={answer.refunds} label={t.payments.refunds} />
            </>
          )}
        </>
      )}
    </section>
  );
}
