/** One doctor's day as the desk sees it: who is in, who is next, and who has not come. */
import type { Appointment, QueueEntry } from '@clinickel/contracts';
import { isAwaiting } from './priority.ts';

export interface DeskDay {
  withDoctor: QueueEntry | null;
  next: QueueEntry | null;
  /** Arrived and yet to be called, including those at vitals. */
  waiting: number;
  /** Of those waiting. */
  emergencies: number;
  elderly: number;
  seen: number;
  left: number;
  /** Booked today and not here, earliest first. */
  notArrived: Appointment[];
}

export function doctorSummary(
  staffId: string,
  entries: readonly QueueEntry[],
  expected: readonly Appointment[],
): DeskDay {
  const mine = entries.filter((one) => one.staffId === staffId);
  const waiting = mine.filter((one) => isAwaiting(one.status));
  return {
    withDoctor: mine.find((one) => one.status === 'consulting') ?? null,
    next: waiting.find((one) => one.turn === 1) ?? null,
    waiting: waiting.length,
    emergencies: waiting.filter((one) => one.priority === 'emergency').length,
    elderly: waiting.filter((one) => one.priority === 'elderly').length,
    seen: mine.filter((one) => one.status === 'done').length,
    left: mine.filter((one) => one.status === 'left').length,
    notArrived: expected
      .filter((one) => one.staffId === staffId)
      .sort((a, b) => a.time.localeCompare(b.time)),
  };
}
