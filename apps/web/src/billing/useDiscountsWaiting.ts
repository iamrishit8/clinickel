/** How many of today's discount requests are at each stage, asked again while in view. */
import type { DiscountsWaiting } from '@clinickel/contracts';
import { useEffect } from 'react';
import { get } from '../auth/api.ts';
import { useAnswer } from '../patients/useAnswer.ts';

const EVERY_MS = 10_000;
const nothing = {};
const read = (path: string) => get<DiscountsWaiting>(path);

export function useDiscountsWaiting(wanted = true) {
  const { answer, refresh } = useAnswer<DiscountsWaiting>(
    '/api/billing/discounts/waiting',
    wanted ? nothing : undefined,
    read,
  );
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
  return {
    counts: answer,
    stamp: answer ? `${answer.waiting}.${answer.approved}.${answer.refused}.${answer.billed}` : '',
  };
}
