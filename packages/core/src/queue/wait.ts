/** How long each waiting patient may wait, from how long this doctor has been taking. */
import type { QueueStatus, Wait } from '@clinickel/contracts';
import { isAwaiting } from './priority.ts';

const MINUTE_MS = 60_000;

/** Fewer consultations than this say too little about a doctor's pace. */
export const MIN_SAMPLES = 5;
export const MAX_SAMPLES = 30;

/** Shorter is a mistaken tap; longer, a step someone forgot to record. */
const SHORTEST_MIN = 1;
const LONGEST_MIN = 60;

/** A longer gap before calling someone who was already here is a break, not part of the pace. */
const CHANGEOVER_MIN = 10;

/** Nobody called for this long: the doctor may be away, so no time is given. */
export const PAUSE_MIN = 30;

const STEP_MIN = 5;

interface Seen {
  checkedInAt: Date;
  consultingAt: Date | null;
  doneAt: Date | null;
}

const minutes = (from: Date, to: Date) => (to.getTime() - from.getTime()) / MINUTE_MS;

/**
 * The minutes each finished consultation of one doctor's day took, latest first: from calling that
 * patient to calling the next one, where the next had already arrived and there was no break.
 */
export function consultationMinutes(day: readonly Seen[]): number[] {
  const called = day
    .flatMap((one) => (one.consultingAt ? [{ ...one, consultingAt: one.consultingAt }] : []))
    .sort((a, b) => a.consultingAt.getTime() - b.consultingAt.getTime());
  return called
    .flatMap((one, index) => {
      const { consultingAt, doneAt } = one;
      if (!doneAt) return [];
      const took = minutes(consultingAt, doneAt);
      if (took < SHORTEST_MIN || took > LONGEST_MIN) return [];
      const next = called[index + 1];
      const gap = next ? minutes(doneAt, next.consultingAt) : -1;
      const handOver = next && next.checkedInAt <= doneAt && gap >= 0 && gap <= CHANGEOVER_MIN;
      return [handOver ? took + gap : took];
    })
    .reverse();
}

/** What is typical: the middle half of the samples. Null until there are enough. */
export interface Pace {
  quick: number;
  slow: number;
}

function quantile(sorted: readonly number[], q: number): number {
  const at = (sorted.length - 1) * q;
  const below = sorted[Math.floor(at)] ?? 0;
  const above = sorted[Math.ceil(at)] ?? below;
  return below + (above - below) * (at - Math.floor(at));
}

/**
 * Today's consultations alone once there are enough of them, as a doctor's pace differs from day
 * to day; until then, topped up with the latest from earlier days.
 */
export function paceFrom(today: readonly number[], earlier: readonly number[]): Pace | null {
  const samples = (today.length >= MIN_SAMPLES ? today : [...today, ...earlier]).slice(
    0,
    MAX_SAMPLES,
  );
  if (samples.length < MIN_SAMPLES) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  return { quick: quantile(sorted, 0.25), slow: quantile(sorted, 0.75) };
}

/**
 * The wait of everyone yet to be seen by one doctor today, by entry. `turn` is each one's place in
 * the order of calling, from 1. The figures are minutes from `now`, rounded outwards to five.
 */
export function estimateWaits(
  day: readonly (Seen & { id: string; status: QueueStatus })[],
  turns: ReadonlyMap<string, number>,
  pace: Pace | null,
  now: Date,
): Map<string, Wait> {
  const waiting = day.filter((one) => isAwaiting(one.status));
  const all = (wait: Wait) => new Map(waiting.map((one) => [one.id, wait]));

  const withDoctor = day.find((one) => one.status === 'consulting')?.consultingAt;
  const lastDone = Math.max(0, ...day.map((one) => one.doneAt?.getTime() ?? 0));
  // Before the first call there is nothing to say when the doctor will begin.
  if (!withDoctor && !lastDone) return all({ state: 'not_started' });
  const elapsed = withDoctor ? minutes(withDoctor, now) : 0;
  const idle = withDoctor ? 0 : minutes(new Date(lastDone), now);
  if (elapsed > LONGEST_MIN || idle > PAUSE_MIN) return all({ state: 'paused' });
  if (!pace) return all({ state: 'unknown' });

  // What is left of the consultation going on. One running over may still take a few minutes.
  const left = withDoctor
    ? { quick: Math.max(0, pace.quick - elapsed), slow: Math.max(STEP_MIN, pace.slow - elapsed) }
    : { quick: 0, slow: 0 };
  return new Map(
    waiting.map((one) => {
      const ahead = (turns.get(one.id) ?? 1) - 1;
      const from = Math.floor((left.quick + ahead * pace.quick) / STEP_MIN) * STEP_MIN;
      const to = Math.ceil((left.slow + ahead * pace.slow) / STEP_MIN) * STEP_MIN;
      return [one.id, { state: 'expected', from, to: Math.max(to, from + STEP_MIN) }];
    }),
  );
}
