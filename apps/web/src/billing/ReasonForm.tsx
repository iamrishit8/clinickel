/**
 * Anything that takes money off the books or gives it back asks why. The hub records it, so it
 * needs the hub but no internet. Nothing is queued on the device: pressing again does it once.
 */
import { MAX_MONEY_REASON } from '@clinickel/contracts';
import { useI18n } from '@clinickel/i18n/react';
import { Button, TextField } from '@clinickel/ui';
import { useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';

export function ReasonForm<Result>({
  title,
  help,
  confirm,
  path,
  body,
  onDone,
  onDiscard,
  children,
}: {
  title: string;
  help: string;
  confirm: string;
  path: string;
  /** All but the reason; absent while what is above is not yet right. */
  body: object | undefined;
  onDone: (result: Result) => void;
  onDiscard: () => void;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const words = t.payments;
  const send = useRepeatablePost();
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const ready = body !== undefined && reason.trim().length >= 3;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || pending) return;
    setPending(true);
    setError(undefined);
    try {
      const { result } = await send<{ result: Result }>(path, {
        ...body,
        reason: reason.trim(),
      });
      onDone(result);
    } catch (thrown) {
      const code = thrown instanceof ApiError ? thrown.code : 'internal';
      setError(
        code === 'unreachable'
          ? words.notSaved
          : code === 'conflict' || code === 'validation_failed'
            ? (thrown as ApiError).message
            : code === 'forbidden' || code === 'unauthenticated'
              ? words.notAllowed
              : words.actionFailed,
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      aria-label={title}
      className="flex w-full flex-col gap-3 rounded-lg border border-border bg-surface p-3"
      onSubmit={(event) => void submit(event)}
      noValidate
    >
      <h2 className="ck-user-text font-medium">{title}</h2>
      <p className="text-muted">{help}</p>
      {children}
      <TextField
        label={words.reason}
        maxLength={MAX_MONEY_REASON}
        autoComplete="off"
        value={reason}
        onChange={(event) => {
          setReason(event.target.value);
          setError(undefined);
        }}
      />
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={!ready || pending}>
          {confirm}
        </Button>
        <Button variant="quiet" onClick={onDiscard}>
          {t.billing.discard}
        </Button>
      </div>
    </form>
  );
}
