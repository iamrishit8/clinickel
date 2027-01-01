/** Walk-in tokens: how a patient moves through the clinic once they have arrived. */
import { QUEUE_STATUSES, type QueueStatus } from '@clinickel/contracts';
import { AppError } from '../errors.ts';

export { MAX_TOKEN, SCREEN_LANGUAGES, type ScreenLanguages } from '@clinickel/contracts';
export { QUEUE_STATUSES, type QueueStatus };

/** The usual next step first; the rest are skipping vitals, leaving and putting mistakes right. */
export const QUEUE_MOVES: Record<QueueStatus, readonly QueueStatus[]> = {
  waiting: ['vitals', 'consulting', 'left'],
  vitals: ['ready', 'consulting', 'waiting', 'left'],
  ready: ['consulting', 'vitals', 'left'],
  consulting: ['done', 'ready'],
  done: ['consulting'],
  left: ['waiting'],
};

/** Still to be seen, or being seen. */
export const isOpen = (status: QueueStatus) => status !== 'done' && status !== 'left';

export function checkMove(from: QueueStatus, to: QueueStatus): void {
  if (!QUEUE_MOVES[from].includes(to)) {
    throw new AppError('validation_failed', 'That step cannot follow this one.');
  }
}

export interface QueueTimes {
  vitalsAt: Date | null;
  consultingAt: Date | null;
  doneAt: Date | null;
}

/** What a move records, so that each doctor's pace can later be worked out. */
export function timesAfter(
  from: QueueStatus,
  to: QueueStatus,
  now: Date,
  { vitalsAt, consultingAt, doneAt }: QueueTimes,
): QueueTimes {
  // Only these three: what is passed in may be a whole entry.
  const times = { vitalsAt, consultingAt, doneAt };
  switch (to) {
    case 'waiting':
      return { vitalsAt: null, consultingAt: null, doneAt: null };
    case 'vitals':
      return { vitalsAt: now, consultingAt: null, doneAt: null };
    case 'ready':
      return { ...times, consultingAt: null, doneAt: null };
    case 'consulting':
      // Reopening a finished consultation keeps when it began.
      return {
        ...times,
        consultingAt: from === 'done' ? consultingAt : now,
        doneAt: null,
      };
    case 'done':
      return { ...times, doneAt: now };
    case 'left':
      return times;
  }
}

/**
 * The next number in one doctor's series for a day. `seen` is the highest the asking device has
 * been shown: a hub restored from a backup may not know the latest ones, and must not give them
 * out again.
 */
export const nextToken = (issued: readonly number[], seen: number) =>
  Math.max(0, seen, ...issued) + 1;
