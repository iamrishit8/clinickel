/**
 * When each doctor sees patients. A week is made of sessions, a session of slots, and a holiday
 * closes days. Dates are `YYYY-MM-DD` and times `HH:MM`, both in the clinic's own time.
 */
import { AppError } from '../errors.ts';

export interface Session {
  /** 1 is Monday, 7 is Sunday. */
  day: number;
  starts: string;
  ends: string;
  slotMinutes: number;
  /** Places kept for people who walk in: booking ahead cannot take them. */
  walkInQuota: number;
  /** The most places patients may book online themselves. */
  onlineQuota: number;
}

export interface DoctorSchedule {
  staffId: string;
  branchId: string;
  sessions: Session[];
}

export interface Holiday {
  id: string;
  /** `null` for every branch. */
  branchId: string | null;
  /** `null` for every doctor. */
  staffId: string | null;
  /** First and last day closed, both included. */
  from: string;
  to: string;
  reason: string;
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const clock = (total: number) =>
  `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;

/** When each slot starts. A last stretch too short for a whole slot is not offered. */
export function slotTimes({
  starts,
  ends,
  slotMinutes,
}: Pick<Session, 'starts' | 'ends' | 'slotMinutes'>): string[] {
  if (!starts || !ends || !(slotMinutes > 0)) return [];
  const first = minutes(starts);
  const count = Math.max(0, Math.floor((minutes(ends) - first) / slotMinutes));
  return Array.from({ length: count }, (_, at) => clock(first + at * slotMinutes));
}

export type SessionProblem = 'order' | 'short' | 'quota' | 'overlap' | 'elsewhere';

const overlap = (a: Session, b: Session) =>
  a.day === b.day && a.starts < b.ends && b.starts < a.ends;

/**
 * What is wrong with each session of one doctor at one branch, by its place in the list.
 * `elsewhere` holds the same doctor's sessions at other branches: nobody is in two places.
 */
export function sessionProblems(
  sessions: readonly Session[],
  elsewhere: readonly Session[] = [],
): Map<number, SessionProblem> {
  const problems = new Map<number, SessionProblem>();
  sessions.forEach((session, index) => {
    const places = slotTimes(session).length;
    const problem: SessionProblem | undefined =
      session.ends <= session.starts
        ? 'order'
        : places === 0
          ? 'short'
          : session.walkInQuota + session.onlineQuota > places
            ? 'quota'
            : sessions.some((other, at) => at !== index && overlap(session, other))
              ? 'overlap'
              : elsewhere.some((other) => overlap(session, other))
                ? 'elsewhere'
                : undefined;
    if (problem) problems.set(index, problem);
  });
  return problems;
}

export function checkSchedule(
  sessions: readonly Session[],
  elsewhere: readonly Session[] = [],
): void {
  const messages: Record<SessionProblem, string> = {
    order: 'A session must end after it starts.',
    short: 'A session is shorter than one slot.',
    quota: 'The walk-in and online places are more than the session has.',
    overlap: 'Two sessions overlap.',
    elsewhere: 'The doctor is at another branch at that time.',
  };
  const issues = [...sessionProblems(sessions, elsewhere)].map(([index, problem]) => ({
    path: `sessions.${index}`,
    message: messages[problem],
  }));
  if (issues.length > 0) {
    throw new AppError('validation_failed', 'Check the doctor’s sessions.', { issues });
  }
}

/**
 * The weeks that still stand. One saved before a branch closed, or before its doctor stopped
 * working there, is kept but offers no slots and blocks nothing.
 */
export function schedulesInForce<Week extends Pick<DoctorSchedule, 'staffId' | 'branchId'>>(
  schedules: readonly Week[],
  staff: readonly { id: string; branches: 'all' | readonly string[] }[],
  branches: readonly { id: string; active: boolean }[],
): Week[] {
  return schedules.filter(({ staffId, branchId }) => {
    const member = staff.find((one) => one.id === staffId);
    return (
      branches.some((branch) => branch.id === branchId && branch.active) &&
      (member?.branches === 'all' || member?.branches.includes(branchId) === true)
    );
  });
}

/** 1 for Monday. */
export const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;

export function holidayOn(
  holidays: readonly Holiday[],
  date: string,
  branchId: string,
  staffId: string,
): Holiday | undefined {
  return holidays.find(
    (holiday) =>
      holiday.from <= date &&
      date <= holiday.to &&
      (holiday.branchId ?? branchId) === branchId &&
      (holiday.staffId ?? staffId) === staffId,
  );
}

export interface DoctorDay {
  /** Why nobody can be given a slot, if the day is closed. */
  holiday: Holiday | undefined;
  /** In time order; none on a closed day. */
  sessions: (Session & { slots: string[] })[];
}

/** One doctor's slots at one branch on one date. */
export function doctorDay(
  schedules: readonly DoctorSchedule[],
  holidays: readonly Holiday[],
  { date, branchId, staffId }: { date: string; branchId: string; staffId: string },
): DoctorDay {
  const holiday = holidayOn(holidays, date, branchId, staffId);
  const day = weekdayOf(date);
  const sessions = holiday
    ? []
    : schedules
        .filter((one) => one.branchId === branchId && one.staffId === staffId)
        .flatMap((one) => one.sessions)
        .filter((session) => session.day === day)
        .sort((a, b) => a.starts.localeCompare(b.starts))
        .map((session) => ({ ...session, slots: slotTimes(session) }));
  return { holiday, sessions };
}

/**
 * How many more may book a session ahead: at the desk or by phone, and online. `taken` counts the
 * appointments already made. Walk-ins are not counted: their places are only held back.
 */
export function placesLeft(session: Session, taken: { online: number; desk: number }) {
  const ahead = Math.max(
    0,
    slotTimes(session).length - session.walkInQuota - taken.online - taken.desk,
  );
  return { desk: ahead, online: Math.max(0, Math.min(ahead, session.onlineQuota - taken.online)) };
}
