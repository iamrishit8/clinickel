/** The bills of a day, and starting one by finding the patient. */
import {
  PAYMENT_METHODS,
  type DayBills as Day,
  type PatientSearchResult,
  type PatientSummary,
} from '@clinickel/contracts';
import { BILLING_PERMISSIONS, type StaffRole } from '@clinickel/core';
import { formatMoney, formatNumber } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, TextField } from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { allows } from '../patients/allows.ts';
import { summaryLine } from '../patients/describe.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import { BillForm } from './BillForm.tsx';
import { DiscountRequests } from './DiscountRequests.tsx';
import { BillList } from './BillList.tsx';
import { PaymentList } from './PaymentList.tsx';
import { useRefreshOnReturn } from './useRefreshOnReturn.ts';
import { RefundList } from './RefundList.tsx';

function FindPatient({ onPick }: { onPick: (patient: PatientSummary) => void }) {
  const { t, locale } = useI18n();
  const words = t.billing;
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const { answer, problem } = useAnswer<PatientSearchResult>(
    '/api/patients/search',
    search.length >= 2 ? { search } : undefined,
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    setSearch(text.trim());
  }

  return (
    <div className="flex flex-col gap-2">
      <form role="search" className="flex flex-wrap items-end gap-2" onSubmit={submit}>
        <TextField
          label={words.findPatient}
          type="search"
          autoComplete="off"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Button type="submit">{words.find}</Button>
      </form>
      {problem && (
        <p role="alert" className="text-warning">
          {problem === 'unreachable' ? words.needsHub : words.loadFailed}
        </p>
      )}
      {answer?.patients.length === 0 && <p className="text-muted">{words.noPatient}</p>}
      {answer && answer.patients.length > 0 && (
        <ul className="flex flex-col gap-2">
          {answer.patients.map((patient) => (
            <li key={patient.id}>
              <Button className="h-auto w-full justify-start py-2" onClick={() => onPick(patient)}>
                <span className="text-start">
                  <span className="ck-user-text block">{patient.fullName}</span>
                  <span className="block text-muted">{summaryLine(locale, t, patient)}</span>
                </span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function DayBills({ roles, active }: { roles: readonly StaffRole[]; active: boolean }) {
  const { locale, t } = useI18n();
  const words = t.billing;
  /** Empty means today, as the hub has it. */
  const [date, setDate] = useState('');
  const { answer, problem, refresh } = useAnswer<Day>('/api/billing/day', date ? { date } : {});
  useRefreshOnReturn(active, refresh);
  const [starting, setStarting] = useState(false);
  const [patient, setPatient] = useState<PatientSummary>();
  const [issued, setIssued] = useState<string>();
  /** How many discounts were asked for here, so that the list is read again. */
  const [asked, setAsked] = useState(0);
  const close = () => {
    setStarting(false);
    setPatient(undefined);
  };
  // A cancelled bill is still listed, and counts for nothing.
  const charged = answer?.bills.filter((bill) => !bill.creditNote) ?? [];
  const total = charged.reduce((sum, bill) => sum + bill.totalPaise, 0);

  return (
    <div className="flex flex-col gap-4">
      {issued && <p role="status">{words.issued(issued)}</p>}
      {asked > 0 && !patient && !issued && <p role="status">{t.discounts.sent}</p>}
      {allows(roles, BILLING_PERMISSIONS.readDiscounts) && (
        <DiscountRequests roles={roles} asked={asked} onChanged={refresh} />
      )}
      {allows(roles, BILLING_PERMISSIONS.issueBills) &&
        (patient ? (
          <BillForm
            key={patient.id}
            patient={patient}
            onIssued={(number) => {
              close();
              setIssued(number);
              setDate('');
              refresh();
            }}
            onAsked={() => {
              close();
              setAsked((times) => times + 1);
            }}
            onDiscard={close}
          />
        ) : starting ? (
          <>
            <FindPatient onPick={setPatient} />
            <Button variant="quiet" className="self-start" onClick={close}>
              {words.discard}
            </Button>
          </>
        ) : (
          <Button
            variant="primary"
            className="self-start"
            onClick={() => {
              setIssued(undefined);
              setStarting(true);
            }}
          >
            {words.newBill}
          </Button>
        ))}
      <TextField
        label={words.date}
        type="date"
        max={answer?.today}
        value={date || (answer?.today ?? '')}
        onChange={(event) => setDate(event.target.value)}
      />
      {!answer && (
        <p className={problem ? 'text-warning' : 'text-muted'}>
          {problem === 'unreachable' ? words.needsHub : problem ? words.loadFailed : t.ui.loading}
        </p>
      )}
      {answer && (
        <p>
          {t.payments.collected}
          {': '}
          {PAYMENT_METHODS.map(
            (method) =>
              `${t.payments.ways[method]} ${formatMoney(locale, answer.collected[method])}`,
          ).join(' · ')}
        </p>
      )}
      {answer && answer.refunds.length > 0 && (
        <section
          aria-label={t.payments.refunds}
          className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
        >
          <h2 className="text-heading">{t.payments.refunds}</h2>
          <RefundList refunds={answer.refunds} label={t.payments.refunds} named />
        </section>
      )}
      {answer && answer.toVerify.length > 0 && (
        <section
          aria-label={t.payments.toVerifyTitle}
          className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3"
        >
          <h2 className="text-heading">{t.payments.toVerifyTitle}</h2>
          <PaymentList
            payments={answer.toVerify}
            label={t.payments.toVerifyTitle}
            roles={roles}
            onChanged={refresh}
            named
          />
        </section>
      )}
      {answer &&
        (answer.bills.length === 0 ? (
          <p className="text-muted">{words.noneThatDay}</p>
        ) : (
          <>
            <p className="font-medium">
              {words.dayTotal(formatNumber(locale, charged.length), formatMoney(locale, total))}
            </p>
            <BillList
              bills={answer.bills}
              label={words.bills}
              named
              roles={roles}
              onChanged={refresh}
              open={issued}
            />
          </>
        ))}
    </div>
  );
}
