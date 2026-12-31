/** One submission at a time, and what went wrong with it. */
import { useI18n } from '@clinickel/i18n/react';
import { useState, type FormEvent } from 'react';
import { ApiError } from './api.ts';

/** What a sender returns: a message, or nothing when it worked. */
// eslint-disable-next-line @typescript-eslint/no-invalid-void-type -- senders that end without returning
type Problem = Promise<string | void>;

export function useSubmit() {
  const words = useI18n().t.access;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  /** `send` returns what is wrong, or nothing when it worked. */
  function submit(send: (form: FormData) => Problem) {
    return async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (pending) return;
      setPending(true);
      setError(undefined);
      try {
        setError((await send(new FormData(event.currentTarget))) ?? undefined);
      } catch (thrown) {
        const lost = thrown instanceof ApiError && thrown.code === 'unreachable';
        setError(lost ? words.unreachable : words.failed);
      }
      setPending(false);
    };
  }

  return { pending, error, submit, clear: () => setError(undefined) };
}

export const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
