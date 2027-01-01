/** Today's queue, asked again every few seconds while the screen is in view. */
import type { Queue } from '@clinickel/contracts';
import { useEffect, useState } from 'react';
import { useAnswer, type Problem } from '../patients/useAnswer.ts';
import { sawNumbers } from './floor.ts';

const EVERY_MS = 5000;

export function useQueue(branchId: string | undefined) {
  const { answer, problem, refresh } = useAnswer<Queue>(
    '/api/queue/day',
    branchId ? { branchId } : undefined,
  );
  // Held until an answer arrives, so that the warning does not blink at each attempt.
  const [stale, setStale] = useState<Problem>();
  useEffect(() => {
    if (problem) setStale(problem);
  }, [problem]);
  useEffect(() => {
    if (!answer || !branchId) return;
    setStale(undefined);
    sawNumbers(answer.date, branchId, answer.entries);
  }, [answer, branchId]);

  useEffect(() => {
    const ask = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    const timer = setInterval(ask, EVERY_MS);
    document.addEventListener('visibilitychange', ask);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', ask);
    };
  }, [refresh]);

  return { queue: answer, stale: problem ?? stale, refresh };
}
