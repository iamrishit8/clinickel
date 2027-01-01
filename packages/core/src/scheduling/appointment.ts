/**
 * Appointments booked ahead: what may be booked, and what may happen to one afterwards. Dates and
 * times are the clinic's own, as in `schedule.ts`.
 */
import { AppError } from '../errors.ts';
import { doctorDay, placesLeft, type DoctorSchedule, type Holiday } from './schedule.ts';

export const APPOINTMENT_STATUSES = ['booked', 'cancelled', 'no_show', 'attended'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

/** How it was asked for. `online` counts against the session's online places. */
export const APPOINTMENT_CHANNELS = ['phone', 'desk', 'online'] as const;
export type AppointmentChannel = (typeof APPOINTMENT_CHANNELS)[number];

export const CANCEL_REASONS = ['patient', 'clinic', 'mistake'] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

/** Further ahead than this is more likely a mistyped date than a plan. */
export const BOOKING_DAYS_AHEAD = 180;

/** A date and time as one text that sorts in order. */
export interface Moment {
  date: string;
  time: string;
}

/** Where the clinics are, whatever the computer's own zone. */
export function momentInIndia(now: Date): Moment {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const of = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';
  return {
    date: `${of('year')}-${of('month')}-${of('day')}`,
    time: `${of('hour')}:${of('minute')}`,
  };
}

export const hasPassed = (slot: Moment, now: Moment) =>
  `${slot.date} ${slot.time}` < `${now.date} ${now.time}`;

export const lastBookableDate = (today: string) =>
  new Date(Date.parse(`${today}T00:00:00Z`) + BOOKING_DAYS_AHEAD * 86_400_000)
    .toISOString()
    .slice(0, 10);

export interface Taken {
  time: string;
  channel: AppointmentChannel;
}

interface Place {
  branchId: string;
  staffId: string;
}

export interface OpenSlots {
  holiday: Holiday | undefined;
  /** Each session's slots that can still be booked this way. */
  sessions: { starts: string; ends: string; free: string[]; left: number }[];
}

/**
 * What may still be booked with one doctor on one date, at the desk or, with `by` as `online`, on
 * the public page. `taken` holds that doctor's appointments there that day which are not cancelled.
 */
export function openSlots(
  schedules: readonly DoctorSchedule[],
  holidays: readonly Holiday[],
  { date, branchId, staffId }: Place & { date: string },
  taken: readonly Taken[],
  now: Moment,
  by: 'desk' | 'online' = 'desk',
): OpenSlots {
  const day = doctorDay(schedules, holidays, { date, branchId, staffId });
  const sessions = day.sessions.map((session) => {
    const within = taken.filter((one) => one.time >= session.starts && one.time < session.ends);
    const online = within.filter((one) => one.channel === 'online').length;
    const places = placesLeft(session, { online, desk: within.length - online })[by];
    const free = session.slots.filter(
      (time) => !within.some((one) => one.time === time) && !hasPassed({ date, time }, now),
    );
    return {
      starts: session.starts,
      ends: session.ends,
      free: places > 0 ? free : [],
      left: Math.min(places, free.length),
    };
  });
  return { holiday: day.holiday, sessions };
}

/** Refuses a booking that the day does not have room for. */
export function checkSlot(open: OpenSlots, { date, time }: Moment, now: Moment): void {
  const refuse = (code: 'validation_failed' | 'conflict', message: string) => {
    throw new AppError(code, message, { issues: [{ path: 'time', message }] });
  };
  if (hasPassed({ date, time }, now)) refuse('validation_failed', 'That time has passed.');
  if (date > lastBookableDate(now.date)) refuse('validation_failed', 'That is too far ahead.');
  if (open.holiday) refuse('conflict', 'The doctor is away that day.');
  if (!open.sessions.some((session) => session.free.includes(time))) {
    refuse('conflict', 'That time is no longer free.');
  }
}

/** Why a booked appointment can no longer be kept as it stands. */
export type AppointmentProblem = 'holiday' | 'no_slot' | 'clash';

/**
 * A schedule or holiday may change under appointments already booked, and two sides apart may fill
 * one slot. `others` are the other appointments of that doctor, branch and date, not cancelled.
 */
export function appointmentProblem(
  schedules: readonly DoctorSchedule[],
  holidays: readonly Holiday[],
  appointment: Place & Moment,
  others: readonly { time: string }[],
): AppointmentProblem | undefined {
  const day = doctorDay(schedules, holidays, appointment);
  if (day.holiday) return 'holiday';
  if (!day.sessions.some((session) => session.slots.includes(appointment.time))) return 'no_slot';
  return others.some((one) => one.time === appointment.time) ? 'clash' : undefined;
}

export type AppointmentChange = 'move' | 'cancel' | 'no_show' | 'undo_no_show';

/**
 * Only a booked appointment is moved or cancelled; one not attended is recorded once its time has
 * come, and can be taken back if the patient turns up after all.
 */
export function checkChange(
  change: AppointmentChange,
  appointment: Moment & { status: AppointmentStatus },
  now: Moment,
): void {
  const needed = change === 'undo_no_show' ? 'no_show' : 'booked';
  if (appointment.status !== needed) {
    throw new AppError('conflict', 'This appointment has changed. Look again.');
  }
  if (change === 'no_show' && !hasPassed(appointment, now)) {
    throw new AppError('validation_failed', 'That appointment is not due yet.');
  }
  // One whose day has gone was attended or not; cancelling it would hide which.
  if (change === 'cancel' && appointment.date < now.date) {
    throw new AppError('validation_failed', 'That day has passed.');
  }
}
