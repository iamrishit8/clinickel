/**
 * Giving a token. With the hub out of reach the request is kept on the device and sent later; the
 * number is only ever the hub's, so none is shown until then.
 */
import { useI18n } from '@clinickel/i18n/react';
import { useState } from 'react';
import { ApiError, post } from '../auth/api.ts';
import { useRepeatableKey } from '../auth/useRepeatablePost.ts';
import { useOutbox } from '../device/outbox.ts';
import { highestSeen, sawNumbers } from './floor.ts';

export interface Arrival {
  patientId: string;
  name: string;
  staffId: string;
  doctor: string;
}

export interface Said {
  tone: 'given' | 'kept' | 'refused';
  text: string;
}

export function useCheckIn(branchId: string, date: string, changed: () => void) {
  const words = useI18n().t.tokens;
  const outbox = useOutbox();
  const keys = useRepeatableKey();
  const [pending, setPending] = useState(false);
  const [said, setSaid] = useState<Said>();

  async function give({ patientId, name, staffId, doctor }: Arrival): Promise<boolean> {
    if (pending) return false;
    setPending(true);
    setSaid(undefined);
    const lastNumber = highestSeen(date, branchId, staffId);
    const path = '/api/queue/check-in';
    const body = { patientId, branchId, staffId, date, lastNumber };
    const key = keys.keyFor(path, body);
    try {
      const answer = await post<{ result: { number: number } }>(
        path,
        body,
        key,
        outbox.owner.staffId,
      );
      keys.done();
      const { number } = answer.result;
      sawNumbers(date, branchId, [{ staffId, number }]);
      setSaid({ tone: 'given', text: words.given(number, name, doctor) });
      changed();
      return true;
    } catch (thrown) {
      const code = thrown instanceof ApiError ? thrown.code : 'internal';
      if (code === 'unreachable') {
        if (await outbox.add({ path, body, key, label: name })) {
          keys.done();
          setSaid({ tone: 'kept', text: words.kept(name) });
          return true;
        }
        setSaid({ tone: 'refused', text: words.notKept });
        return false;
      }
      const text =
        code === 'conflict'
          ? words.notGiven
          : code === 'forbidden' || code === 'unauthenticated'
            ? words.refused
            : words.failed;
      setSaid({ tone: 'refused', text });
      changed();
      return false;
    } finally {
      setPending(false);
    }
  }

  return { give, pending, said, clear: () => setSaid(undefined) };
}
