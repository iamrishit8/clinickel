/**
 * Saving a change to the clinic. Nothing is queued on the device: with the hub out of reach the
 * typed details stay in the form, and a save whose answer was lost is not made twice.
 */
import { useI18n } from '@clinickel/i18n/react';
import { useToast } from '@clinickel/ui';
import { useState } from 'react';
import { ApiError } from '../auth/api.ts';
import { useRepeatablePost } from '../auth/useRepeatablePost.ts';

export function useSave(
  saved: () => void,
  /** Where the screen itself shows the change, a toast each time only gets in the way. */
  { quiet = false } = {},
) {
  const { t } = useI18n();
  const words = t.setup;
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const send = useRepeatablePost();

  async function save(path: string, body: object): Promise<boolean> {
    if (pending) return false;
    setPending(true);
    setError(undefined);
    try {
      await send(path, body);
      if (!quiet) toast.show({ tone: 'success', title: words.saved });
      saved();
      return true;
    } catch (thrown) {
      const code = thrown instanceof ApiError ? thrown.code : 'internal';
      setError(
        code === 'unreachable'
          ? words.notSaved
          : code === 'conflict'
            ? words.conflict
            : code === 'forbidden' || code === 'unauthenticated'
              ? words.refused
              : t.access.failed,
      );
      return false;
    } finally {
      setPending(false);
    }
  }

  return { pending, error, save, clear: () => setError(undefined) };
}
