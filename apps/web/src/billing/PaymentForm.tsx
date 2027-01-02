/**
 * Taking money: for a bill, or in advance. Several ways of paying at once make a split payment.
 * The hub records it, so it needs the hub but no internet. UPI money nobody has seen arrive is
 * recorded as to be verified. Nothing is queued on the device: pressing again records once.
 */
import {
  MAX_BILL_PAISE,
  MAX_PAYMENT_REFERENCE,
  PAYMENT_METHODS,
  type PatientBills,
  type PaymentMethod,
  type UpiQr,
  type UpiStatus,
} from '@clinickel/contracts';
import { looksLikeCardNumber, paiseFromRupees, rupeesFromPaise } from '@clinickel/core';
import { formatMoney } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, QrCode, SelectField, TextField } from '@clinickel/ui';
import { useState, type FormEvent } from 'react';
import { ApiError, post } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';
import { useAnswer } from '../patients/useAnswer.ts';
import { usePriceList } from './usePriceList.ts';

type Way = PaymentMethod | 'advance';

const blank: Record<Way, string> = { cash: '', upi: '', card: '', advance: '' };

/** Empty is nothing; anything else that is not an amount is a mistake. */
const paise = (typed: string) => (typed.trim() === '' ? 0 : paiseFromRupees(typed, MAX_BILL_PAISE));

export function PaymentForm({
  patient,
  bill,
  onDone,
  onDiscard,
}: {
  patient: { id: string; fullName: string };
  /** Absent: an advance. */
  bill?: { id: string; number: string; branchId: string; duePaise: number } | undefined;
  onDone: (message: string) => void;
  onDiscard: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.payments;
  const money = (amount: number) => formatMoney(locale, amount);
  const { answer: prices, problem } = usePriceList();
  const { answer: account } = useAnswer<PatientBills>(
    '/api/billing/patient',
    bill ? { patientId: patient.id } : undefined,
  );
  const send = useRepeatablePost();
  const [branch, setBranch] = useState('');
  const [typed, setTyped] = useState(blank);
  const [references, setReferences] = useState({ upi: '', card: '' });
  const [qr, setQr] = useState<UpiQr & { amountPaise: number }>();
  const [status, setStatus] = useState<UpiStatus>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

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

  const branchId = bill?.branchId ?? (branch || (prices.branches[0]?.id ?? ''));
  const upiId = prices.branches.find((one) => one.id === branchId)?.upiId ?? null;
  const held = bill ? Math.max(account?.advanceHeldPaise ?? 0, 0) : 0;
  const ways: Way[] = [...PAYMENT_METHODS, ...(held > 0 ? ['advance' as const] : [])];
  const amounts = ways.map((way) => [way, paise(typed[way])] as const);
  const of = (way: Way) => amounts.find(([one]) => one === way)?.[1] ?? 0;
  const total = amounts.reduce((sum, [, amount]) => sum + (amount ?? 0), 0);
  const upiPaise = of('upi');
  // A code is for one amount; another amount needs another code.
  const shown = qr && qr.amountPaise === upiPaise ? qr : undefined;

  const wrong = amounts.some(([, amount]) => amount === undefined)
    ? words.badAmount
    : of('advance') > held
      ? words.overAdvance(money(held))
      : bill && total > bill.duePaise
        ? words.overDue(money(bill.duePaise))
        : looksLikeCardNumber(references.card) || looksLikeCardNumber(references.upi)
          ? words.cardNumber
          : undefined;
  const ready = total > 0 && !wrong;

  const set = (way: Way, value: string) => {
    setTyped({ ...typed, [way]: value });
    setError(undefined);
    if (way === 'upi') setStatus(undefined);
  };
  const rest = (way: Way) => {
    const others = total - (of(way) ?? 0);
    const left = Math.max((bill?.duePaise ?? 0) - others, 0);
    return way === 'advance' ? Math.min(left, held) : left;
  };

  const failure = (thrown: unknown) => {
    const code = thrown instanceof ApiError ? thrown.code : 'internal';
    return code === 'unreachable'
      ? words.notRecorded
      : code === 'conflict' || code === 'validation_failed'
        ? (thrown as ApiError).message
        : code === 'forbidden' || code === 'unauthenticated'
          ? words.refused
          : words.failed;
  };

  async function showCode(amountPaise: number) {
    setError(undefined);
    setStatus(undefined);
    try {
      const made = await post<UpiQr>('/api/billing/upi/code', { branchId, amountPaise });
      setQr({ ...made, amountPaise });
    } catch (thrown) {
      setError(failure(thrown));
    }
  }

  async function ask(code: UpiQr & { amountPaise: number }) {
    setStatus(undefined);
    try {
      const answer = await post<{ status: UpiStatus }>('/api/billing/upi/status', {
        upiRequest: code.upiRequest,
        amountPaise: code.amountPaise,
      });
      setStatus(answer.status);
    } catch {
      setStatus('unknown');
    }
  }

  async function record(event: FormEvent) {
    event.preventDefault();
    if (!ready || pending) return;
    setPending(true);
    setError(undefined);
    try {
      const { result } = await send<{ result: { toVerifyPaise: number } }>('/api/billing/pay', {
        patientId: patient.id,
        branchId,
        ...(bill && { billId: bill.id }),
        parts: PAYMENT_METHODS.flatMap((method) => {
          const amountPaise = of(method);
          if (!amountPaise) return [];
          const reference = method === 'cash' ? '' : references[method].trim();
          return [
            {
              method,
              amountPaise,
              ...(reference && { reference }),
              ...(method === 'upi' && shown && { upiRequest: shown.upiRequest }),
            },
          ];
        }),
        fromAdvancePaise: of('advance') ?? 0,
      });
      onDone(
        result.toVerifyPaise > 0
          ? words.recordedToVerify(money(total), money(result.toVerifyPaise))
          : words.recorded(money(total)),
      );
    } catch (thrown) {
      setError(failure(thrown));
    } finally {
      setPending(false);
    }
  }

  const title = bill ? words.payFor(bill.number) : words.advanceFrom(patient.fullName);
  return (
    <form
      aria-label={title}
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3"
      onSubmit={(event) => void record(event)}
      noValidate
    >
      <h2 className="ck-user-text text-heading">{title}</h2>
      {bill && <p className="font-medium">{words.due(money(bill.duePaise))}</p>}
      {!bill && prices.branches.length > 1 && (
        <SelectField
          label={t.billing.branch}
          value={branchId}
          onChange={(event) => setBranch(event.target.value)}
          options={prices.branches.map((one) => ({ value: one.id, label: one.name }))}
        />
      )}
      {ways.map((way) => (
        <div key={way} className="flex flex-wrap items-end gap-2">
          <TextField
            label={way === 'advance' ? words.fromAdvance(money(held)) : words.amountIn[way]}
            inputMode="decimal"
            autoComplete="off"
            value={typed[way]}
            onChange={(event) => set(way, event.target.value)}
          />
          {bill && rest(way) > 0 && rest(way) !== of(way) && (
            <Button
              variant="quiet"
              aria-label={words.fillNamed(words.ways[way], money(rest(way)))}
              onClick={() => set(way, rupeesFromPaise(rest(way)))}
            >
              {words.fill(money(rest(way)))}
            </Button>
          )}
          {(way === 'upi' || way === 'card') && !!of(way) && (
            <TextField
              label={way === 'upi' ? words.upiReference : words.cardReference}
              maxLength={MAX_PAYMENT_REFERENCE}
              autoComplete="off"
              value={references[way]}
              onChange={(event) => {
                setReferences({ ...references, [way]: event.target.value });
                setError(undefined);
              }}
            />
          )}
        </div>
      ))}
      {!!upiPaise &&
        (upiId === null ? (
          <p className="text-muted">{words.noUpiId}</p>
        ) : shown ? (
          <div className="flex flex-col items-start gap-2">
            <QrCode value={shown.link} label={words.qrLabel(money(shown.amountPaise))} />
            <p className="text-muted">
              {upiId} · {money(shown.amountPaise)}
            </p>
            {shown.confirms ? (
              <Button onClick={() => void ask(shown)}>{words.checkUpi}</Button>
            ) : (
              <p className="text-warning">{words.cannotConfirm}</p>
            )}
            {status && (
              <p role="status" className={status === 'paid' ? undefined : 'text-warning'}>
                {words.upiStatus[status]}
              </p>
            )}
          </div>
        ) : (
          <Button className="self-start" onClick={() => void showCode(upiPaise)}>
            {words.showQr}
          </Button>
        ))}
      {!!upiPaise && status !== 'paid' && <p className="text-muted">{words.toVerifyHelp}</p>}
      {wrong && (
        <p role="alert" className="text-danger">
          {wrong}
        </p>
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={!ready || pending}>
          {total > 0 ? words.record(money(total)) : words.recordPayment}
        </Button>
        <Button variant="quiet" onClick={onDiscard}>
          {t.billing.discard}
        </Button>
      </div>
    </form>
  );
}
