/**
 * The frame of the insurance forms. The hub records what they send, so they need the hub but no
 * internet. Nothing is queued on the device: pressing again records once.
 */
import { useI18n } from '@clinickel/i18n/react';
import { Button } from '@clinickel/ui';
import { useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';

export function SaveForm({
  title,
  help,
  confirm,
  path,
  body,
  onSaved,
  onDiscard,
  children,
}: {
  title: string;
  help: string;
  confirm: string;
  path: string;
  /** Absent while what is above is not yet right. */
  body: object | undefined;
  onSaved: () => void;
  onDiscard: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const words = t.insurance;
  const send = useRepeatablePost();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!body || pending) return;
    setPending(true);
    setError(undefined);
    try {
      await send(path, body);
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
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      aria-label={title}
      className="flex w-full flex-col gap-3 rounded-lg border border-border bg-surface p-3"
      onSubmit={(event) => void submit(event)}
      onChange={() => setError(undefined)}
      noValidate
    >
      <h3 className="ck-user-text font-medium">{title}</h3>
      <p className="text-muted">{help}</p>
      {children}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={!body || pending}>
          {confirm}
        </Button>
        <Button variant="quiet" onClick={onDiscard}>
          {t.billing.discard}
        </Button>
      </div>
    </form>
  );
}

export function Check({
  label,
  checked,
  onChange,
  note,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  note?: string | undefined;
}) {
  return (
    <label className="ck-user-text flex min-h-11 items-center gap-2">
      <input
        type="checkbox"
        className="size-5 shrink-0"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        {label}
        {note && <span className="block text-warning">{note}</span>}
      </span>
    </label>
  );
}
