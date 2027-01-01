/** The board, asked of the clinic server every few seconds. */
import type { Board } from '@clinickel/contracts';
import { useEffect, useState } from 'react';
import { ApiError, post } from '../auth/api.ts';
import { forgetCredential, readCredential } from './credential.ts';

const EVERY_MS = 3000;

export type ScreenState =
  'connecting' | 'live' | 'unreachable' | 'notSetUp' | 'turnedOff' | 'notHub';

export function useBoard() {
  const [board, setBoard] = useState<Board>();
  const [at, setAt] = useState<Date>();
  const [state, setState] = useState<ScreenState>('connecting');

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function ask() {
      // Read each time, so a screen set up again in another window is picked up.
      const credential = readCredential();
      if (!credential) {
        setState((was) => (was === 'turnedOff' ? was : 'notSetUp'));
        setBoard(undefined);
      } else {
        try {
          const answer = await post<Board>('/api/tv/board', credential);
          if (stopped) return;
          setBoard(answer);
          setAt(new Date());
          setState('live');
        } catch (error) {
          if (stopped) return;
          const code = error instanceof ApiError ? error.code : 'internal';
          if (code === 'not_found') {
            forgetCredential();
            setBoard(undefined);
            setState('turnedOff');
          } else {
            setState(code === 'forbidden' ? 'notHub' : 'unreachable');
          }
        }
      }
      // One at a time: a slow answer is not asked for again meanwhile.
      if (!stopped) timer = setTimeout(() => void ask(), EVERY_MS);
    }
    void ask();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);

  return { board, at, state };
}
