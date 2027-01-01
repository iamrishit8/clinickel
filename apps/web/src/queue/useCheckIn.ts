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
import type { SlipToken } from './useSlipPrinter.tsx';

export interface Arrival {
  patientId: string;
  name: string;
  staffId: string;
  doctor: string;
  /** The patient's language, for their slip. */
  language: string;
  appointmentTime?: string;
}

export interface Said {
  tone: 'given' | 'kept' | 'refused';
  text: string;
  /** What to print, once the hub has given a number. */
  token?: SlipToken;
}

export function useCheckIn(branchId: string, date: string, changed: () => void) {
  const words = useI18n().t.tokens;
  const outbox = useOutbox();
  const keys = useRepeatableKey();
  const [pending, setPending] = useState(false);
  const [said, setSaid] = useState<Said>();

  async function give(arrival: Arrival): Promise<boolean> {
    const { patientId, name, staffId, doctor, language, appointmentTime } = arrival;
    if (pending) return false;
    // Asked for already and still waiting: a second request would only come back refused.
    const held = outbox.entries.some(
      (one) =>
        one.path === '/api/queue/check-in' &&
        one.status === 'waiting' &&
        one.body.patientId === patientId &&
        one.body.staffId === staffId &&
        one.body.branchId === branchId &&
        one.body.date === date,
    );
    if (held) {
      outbox.send();
      setSaid({ tone: 'kept', text: words.kept(name) });
      return true;
    }
    setPending(true);
    setSaid(undefined);
    const lastNumber = highestSeen(date, branchId, staffId);
    const path = '/api/queue/check-in';
    const body = { patientId, branchId, staffId, date, lastNumber };
    const key = keys.keyFor(path, body);
    try {
      const answer = await post<{ result: { entryId: string; number: number } }>(
        path,
        body,
        key,
        outbox.owner.staffId,
      );
      keys.done();
      const { entryId, number } = answer.result;
      sawNumbers(date, branchId, [{ staffId, number }]);
      const token = {
        entryId,
        number,
        doctor,
        patientName: name,
        language,
        issuedAt: new Date().toISOString(),
        appointmentTime: appointmentTime ?? null,
      };
      setSaid({ tone: 'given', text: words.given(number, name, doctor), token });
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
