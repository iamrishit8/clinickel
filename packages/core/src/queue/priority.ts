/** Who is called next: token order, except for emergencies and the elderly. */
import { PRIORITIES, type Priority, type QueueStatus } from '@clinickel/contracts';
import { ageOn } from '../patients/age.ts';

export { MAX_REASON } from '@clinickel/contracts';
export { PRIORITIES, type Priority };

export const ELDERLY_AGE = 60;

/** The priority a person gets on arrival, before anyone looks at them. */
export const priorityOnArrival = (dateOfBirth: string | null, today: string): Priority =>
  dateOfBirth && ageOn(dateOfBirth, today) >= ELDERLY_AGE ? 'elderly' : 'none';

/** Arrived and not yet with the doctor. */
export const isAwaiting = (status: QueueStatus) =>
  status === 'waiting' || status === 'vitals' || status === 'ready';

interface Placed {
  number: number;
  priority: Priority;
}

/** Whether calling this person now takes them past someone who came first and has no priority. */
export const goesAhead = (one: Placed, waiting: readonly Placed[]) =>
  one.priority === 'elderly' &&
  waiting.some((other) => other.priority === 'none' && other.number < one.number);

/**
 * One doctor's waiting patients in the order they should be called.
 *
 * Emergencies go first, without limit. The elderly may go ahead of their number, but never twice
 * running while others wait: after one has, the next to be called is whoever came first.
 */
export function turnOrder<T extends Placed>(
  waiting: readonly T[],
  /** The last one called, emergencies aside, went ahead of their number. */
  lastWentAhead: boolean,
): T[] {
  const inNumberOrder = [...waiting].sort((a, b) => a.number - b.number);
  const order = inNumberOrder.filter((one) => one.priority === 'emergency');
  const elderly = inNumberOrder.filter((one) => one.priority === 'elderly');
  const others = inNumberOrder.filter((one) => one.priority === 'none');
  let ahead = lastWentAhead;
  for (;;) {
    const old = elderly[0];
    const other = others[0];
    if (!old || !other) return [...order, ...elderly, ...others];
    const byNumber = old.number < other.number;
    if (byNumber || !ahead) {
      order.push(old);
      elderly.shift();
      ahead = !byNumber;
    } else {
      order.push(other);
      others.shift();
      ahead = false;
    }
  }
}

/** Read from the day's tokens of one doctor, so that the rule holds across screens and restarts. */
export function lastWentAhead(
  day: readonly { priority: Priority; consultingAt: Date | null; wentAhead: boolean }[],
): boolean {
  let last: { at: number; wentAhead: boolean } | undefined;
  for (const { priority, consultingAt, wentAhead } of day) {
    const at = consultingAt?.getTime();
    if (priority === 'emergency' || at === undefined) continue;
    if (!last || at > last.at) last = { at, wentAhead };
  }
  return last?.wentAhead ?? false;
}
