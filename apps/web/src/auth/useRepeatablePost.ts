/**
 * A write that is safe to send again. The same body sent again after a lost answer carries the
 * same key, so the hub does it once and answers as it did the first time.
 */
import { newId } from '@clinickel/core';
import { useCallback, useRef } from 'react';
import { post } from './api.ts';

export function useRepeatablePost() {
  const sent = useRef({ text: '', key: '' });
  return useCallback(async <Result>(path: string, body: object): Promise<Result> => {
    const text = path + JSON.stringify(body);
    if (sent.current.text !== text) sent.current = { text, key: newId() };
    const result = await post<Result>(path, body, sent.current.key);
    // Sending the same thing after an answer is a new change.
    sent.current = { text: '', key: '' };
    return result;
  }, []);
}
