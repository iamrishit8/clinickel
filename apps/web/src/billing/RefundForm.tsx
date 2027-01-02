/** Giving money held for a patient back to them. */
import {
  MAX_BILL_PAISE,
  MAX_PAYMENT_REFERENCE,
  PAYMENT_METHODS,
  type PaymentMethod,
} from '@clinickel/contracts';
import { looksLikeCardNumber, paiseFromRupees, rupeesFromPaise } from '@clinickel/core';
import { formatMoney } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { SelectField, TextField } from '@clinickel/ui';
import { useState } from 'react';
import { ReasonForm } from './ReasonForm.tsx';
import { usePriceList } from './usePriceList.ts';

export function RefundForm({
  patient,
  refundablePaise,
  onDone,
  onDiscard,
}: {
  patient: { id: string; fullName: string };
  refundablePaise: number;
  onDone: (message: string) => void;
  onDiscard: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.payments;
  const money = (paise: number) => formatMoney(locale, paise);
  const { answer: prices, problem } = usePriceList();
  const [branch, setBranch] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [typed, setTyped] = useState(rupeesFromPaise(refundablePaise));
  const [reference, setReference] = useState('');

  if (!prices) {
    return (
      <p className={problem ? 'text-warning' : 'text-muted'}>
        {problem === 'unreachable'
          ? t.billing.needsHub
          : problem
            ? t.billing.loadFailed
            : t.ui.loading}
      </p>
    );
  }

  const branchId = branch || (prices.branches[0]?.id ?? '');
  const amountPaise = paiseFromRupees(typed, MAX_BILL_PAISE);
  const slip = method === 'cash' ? '' : reference.trim();
  const wrong = !amountPaise
    ? words.badAmount
    : amountPaise > refundablePaise
      ? words.overRefund(money(refundablePaise))
      : looksLikeCardNumber(slip)
        ? words.cardNumber
        : undefined;

  return (
    <ReasonForm
      title={words.giveBackTitle(patient.fullName)}
      help={words.giveBackHelp(money(refundablePaise))}
      confirm={amountPaise && !wrong ? words.recordRefund(money(amountPaise)) : words.giveBack}
      path="/api/billing/refund"
      body={
        wrong || !amountPaise
          ? undefined
          : {
              patientId: patient.id,
              branchId,
              method,
              amountPaise,
              ...(slip && { reference: slip }),
            }
      }
      onDone={() => onDone(words.refunded(money(amountPaise ?? 0)))}
      onDiscard={onDiscard}
    >
      {prices.branches.length > 1 && (
        <SelectField
          label={t.billing.branch}
          value={branchId}
          onChange={(event) => setBranch(event.target.value)}
          options={prices.branches.map((one) => ({ value: one.id, label: one.name }))}
        />
      )}
      <SelectField
        label={words.howGiven}
        value={method}
        onChange={(event) => setMethod(event.target.value as PaymentMethod)}
        options={PAYMENT_METHODS.map((one) => ({ value: one, label: words.ways[one] }))}
      />
      <TextField
        label={words.refundAmount}
        inputMode="decimal"
        autoComplete="off"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
      {method !== 'cash' && (
        <TextField
          label={method === 'upi' ? words.upiReference : words.cardReference}
          maxLength={MAX_PAYMENT_REFERENCE}
          autoComplete="off"
          value={reference}
          onChange={(event) => setReference(event.target.value)}
        />
      )}
      {wrong && (
        <p role="alert" className="text-danger">
          {wrong}
        </p>
      )}
    </ReasonForm>
  );
}
