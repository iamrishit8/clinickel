/**
 * The doctor's templates and usual medicines, as the hub has them. What it last said is kept on the
 * device, so that a tap still works with the hub away.
 */
import type { PrescribingHabits } from '@clinickel/contracts';
import { useEffect, useState } from 'react';
import { useOutbox } from '../device/outbox.ts';
import { device } from '../device/store.ts';
import { useAnswer } from '../patients/useAnswer.ts';

export function useHabits() {
  const { owner } = useOutbox();
  const { answer, problem, refresh } = useAnswer<PrescribingHabits>(
    '/api/prescriptions/habits',
    {},
  );
  const [kept, setKept] = useState<PrescribingHabits>();

  useEffect(() => {
    if (answer) void device.rememberHabits(owner, answer).catch(() => undefined);
  }, [answer, owner]);

  const away = problem !== undefined && problem !== 'refused';
  useEffect(() => {
    if (away && !answer) void device.keptHabits(owner).then(setKept, () => undefined);
  }, [away, answer, owner]);

  return { habits: answer ?? (away ? kept : undefined), problem, refresh };
}
