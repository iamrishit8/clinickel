/**
 * Recording the opening cash and the count. The hub records both, so they need the hub but no
 * internet. Nothing is queued on the device: pressing again records once.
 */
import { MAX_BILL_PAISE, MAX_MONEY_REASON } from '@clinickel/contracts';
import { needsCashReason, paiseFromRupees } from '@clinickel/core';
import { formatMoney } from '@clinickel/i18n';
import { useI18n } from '@clinickel/i18n/react';
import { Button, TextField } from '@clinickel/ui';
import { useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';

function AmountForm({
  title,
  help,
  label,
  confirm,
  startWith,
  expectedPaise,
  note,
  path,
  body,
  onSaved,
  onStale,
  onDiscard,
}: {
  title: string;
  help: string;
  label: string;
  confirm: string;
  startWith: string;
  /** What the amount ought to be; null where nothing says. */
  expectedPaise: number | null;
  /** Said under the amount; `paise` is absent until an amount is typed. */
  note: (paise: number | undefined) => ReactNode;
  path: string;
  body: (paise: number) => object;
  onSaved: () => void;
  onStale?: () => void;
  onDiscard?: (() => void) | undefined;
}) {
  const { t } = useI18n();
  const words = t.cash;
  const send = useRepeatablePost();
  const [typed, setTyped] = useState(startWith);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const paise = paiseFromRupees(typed, MAX_BILL_PAISE);
  const differs = paise !== undefined && needsCashReason(expectedPaise, paise);
  const ready = paise !== undefined && (!differs || reason.trim().length >= 3);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || pending) return;
    setPending(true);
    setError(undefined);
    try {
      await send(path, { ...body(paise), ...(differs && { reason: reason.trim() }) });
      onSaved();
    } catch (thrown) {
      const code = thrown instanceof ApiError ? thrown.code : 'internal';
      setError(
        code === 'unreachable'
          ? words.notSaved
          : code === 'conflict' || code === 'validation_failed'
            ? (thrown as ApiError).message
            : code === 'forbidden' || code === 'unauthenticated'
              ? t.payments.notAllowed
              : words.failed,
      );
      if (code === 'conflict') onStale?.();
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      aria-label={title}
      className="flex flex-col gap-3"
      onSubmit={(event) => void submit(event)}
      noValidate
    >
      <h3 className="font-medium">{title}</h3>
      <p className="text-muted">{help}</p>
      <TextField
        label={label}
        inputMode="decimal"
        autoComplete="off"
        value={typed}
        onChange={(event) => {
          setTyped(event.target.value);
          setError(undefined);
        }}
      />
      {typed.trim() !== '' && paise === undefined && (
        <p className="text-warning">{t.payments.badAmount}</p>
      )}
      <div aria-live="polite">{note(paise)}</div>
      {differs && (
        <TextField
          label={words.reason}
          maxLength={MAX_MONEY_REASON}
          autoComplete="off"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      )}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={!ready || pending}>
          {confirm}
        </Button>
        {onDiscard && (
          <Button variant="quiet" onClick={onDiscard}>
            {t.billing.discard}
          </Button>
        )}
      </div>
    </form>
  );
}

export function OpeningForm({
  branchId,
  carriedPaise,
  onSaved,
  onDiscard,
}: {
  branchId: string;
  carriedPaise: number | null;
  onSaved: (message: string) => void;
  onDiscard: (() => void) | undefined;
}) {
  const { locale, t } = useI18n();
  const words = t.cash;
  return (
    <AmountForm
      title={words.openingTitle}
      help={words.openingHelp}
      label={words.openingAmount}
      confirm={words.recordOpening}
      // Not filled in: the drawer is to be looked at, not the figure accepted.
      startWith=""
      expectedPaise={carriedPaise}
      note={() =>
        carriedPaise !== null && (
          <p className="text-muted">{words.carried(formatMoney(locale, carriedPaise))}</p>
        )
      }
      path="/api/billing/cash/open"
      body={(openingPaise) => ({ branchId, openingPaise })}
      onSaved={() => onSaved(words.openingSaved)}
      onDiscard={onDiscard}
    />
  );
}

export function CountForm({
  branchId,
  expectedPaise,
  again,
  onSaved,
  onStale,
}: {
  branchId: string;
  expectedPaise: number;
  again: boolean;
  onSaved: (message: string) => void;
  onStale: () => void;
}) {
  const { locale, t } = useI18n();
  const words = t.cash;
  const money = (paise: number) => formatMoney(locale, paise);
  return (
    <AmountForm
      title={again ? words.countAgain : words.countTitle}
      help={words.countHelp}
      label={words.countedAmount}
      confirm={words.recordCount}
      startWith=""
      expectedPaise={expectedPaise}
      note={(paise) =>
        paise !== undefined && (
          <p className={paise === expectedPaise ? 'font-medium' : 'font-medium text-warning'}>
            {paise === expectedPaise
              ? words.matches
              : paise < expectedPaise
                ? words.short(money(expectedPaise - paise))
                : words.over(money(paise - expectedPaise))}
          </p>
        )
      }
      path="/api/billing/cash/count"
      body={(countedPaise) => ({ branchId, countedPaise, expectedPaise })}
      onSaved={() => onSaved(words.countSaved)}
      onStale={onStale}
    />
  );
}
