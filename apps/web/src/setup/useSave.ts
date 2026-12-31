/**
 * Saving a change to the clinic. Nothing is queued on the device: with the hub out of reach the
 * typed details stay in the form. The same details sent again carry the same key, so a save whose
 * answer was lost is not made twice.
 */
import { newId } from '@clinickel/core';
import { useI18n } from '@clinickel/i18n/react';
import { useToast } from '@clinickel/ui';
import { useRef, useState } from 'react';
import { ApiError, post } from '../auth/api.ts';

export function useSave(saved: () => void) {
  const { t } = useI18n();
  const words = t.setup;
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const sent = useRef({ text: '', key: '' });

  async function save(path: string, body: object): Promise<boolean> {
    if (pending) return false;
    const text = path + JSON.stringify(body);
    if (sent.current.text !== text) sent.current = { text, key: newId() };
    setPending(true);
    setError(undefined);
    try {
      await post(path, body, sent.current.key);
      // Saving the same details later is a new change.
      sent.current = { text: '', key: '' };
      toast.show({ tone: 'success', title: words.saved });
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
