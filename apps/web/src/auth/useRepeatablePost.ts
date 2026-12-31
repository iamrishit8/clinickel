/**
 * A write that is safe to send again. The same body sent again after a lost answer carries the
 * same key, so the hub does it once and answers as it did the first time.
 */
import { newId } from '@clinickel/core';
import { useCallback, useMemo, useRef } from 'react';
import { post } from './api.ts';

export function useRepeatableKey() {
  const sent = useRef({ text: '', key: '' });
  return useMemo(
    () => ({
      keyFor(path: string, body: object) {
        const text = path + JSON.stringify(body);
        if (sent.current.text !== text) sent.current = { text, key: newId() };
        return sent.current.key;
      },
      /** Answered, or handed to the outbox: sending the same thing after this is a new change. */
      done() {
        sent.current = { text: '', key: '' };
      },
    }),
    [],
  );
}

export function useRepeatablePost() {
  const { keyFor, done } = useRepeatableKey();
  return useCallback(
    async <Result>(path: string, body: object): Promise<Result> => {
      const result = await post<Result>(path, body, keyFor(path, body));
      done();
      return result;
    },
    [keyFor, done],
  );
}
