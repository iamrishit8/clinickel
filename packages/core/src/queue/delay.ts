/**
 * Who is told that a doctor is running late, in what words, and until when a message is still
 * worth sending. A person decides that a doctor is late; these only say when it looks so.
 * Times are `HH:MM` and dates `YYYY-MM-DD`, both in the clinic's own time.
 */
import { DELAY_MESSAGE_STATUSES, DELAY_MINUTES, DELAY_NOT_SENT } from '@clinickel/contracts';

export { DELAY_MESSAGE_STATUSES, DELAY_MINUTES, DELAY_NOT_SENT };

/** A session this long begun, with nobody called, looks late. */
export const LATE_AFTER_MIN = 15;

/** A session may be told about this long after it should have ended. */
const OVERRUN_MIN = 120;

/** A message is tried at least this long, even for a time already reached. */
const BOOKED_TRY_MIN = 15;
const TOKEN_TRY_MIN = 30;

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

export interface SessionHours {
  starts: string;
  ends: string;
}

/** Today's sessions that can still be told about, earliest first. */
export function sessionsToTell<Session extends SessionHours>(
  sessions: readonly Session[],
  now: string,
): Session[] {
  return sessions
    .filter((one) => minutesOf(one.ends) + OVERRUN_MIN > minutesOf(now))
    .sort((a, b) => a.starts.localeCompare(b.starts));
}

/**
 * People holding tokens belong to the session going on, or next to begin: they are not told
 * about a later one.
 */
export function tellsTokens(
  sessions: readonly SessionHours[],
  session: SessionHours,
  now: string,
): boolean {
  const open = sessionsToTell(sessions, now);
  const current = open.find((one) => one.ends > now) ?? open.at(-1);
  return current?.starts === session.starts;
}

/** `calls` are the times patients were called today. One called a little early counts. */
export function seemsLate(session: SessionHours, now: string, calls: readonly string[]): boolean {
  const from = minutesOf(session.starts);
  return (
    minutesOf(now) >= from + LATE_AFTER_MIN &&
    now < session.ends &&
    !calls.some((call) => minutesOf(call) >= from - LATE_AFTER_MIN * 2)
  );
}

/** Whether a booking at this time is one of the session's. */
export const inSession = (time: string, session: SessionHours) =>
  time >= session.starts && time < session.ends;

const instant = (date: string, time: string) => Date.parse(`${date}T${time}:00+05:30`);

/**
 * After this a late alert can no longer help and is not sent. A booked patient sets out before
 * their time; one holding a token is already on the way or there.
 */
export function delayMessageExpiry(date: string, appointmentTime: string | null, now: Date): Date {
  const soonest = now.getTime() + (appointmentTime ? BOOKED_TRY_MIN : TOKEN_TRY_MIN) * 60_000;
  const booked = appointmentTime ? instant(date, appointmentTime) : 0;
  return new Date(Math.max(soonest, booked));
}

export interface DelayWords {
  clinic: string;
  phone: string;
  doctor: string;
  minutes: number;
  appointmentTime: string | null;
  number: number | null;
}

/**
 * Fixed wording, in the languages that have been written. It names no patient: others in a family
 * may read the phone. It never says to come later, as the doctor may catch up.
 */
export function delayText(language: string, words: DelayWords): string {
  const { clinic, phone, doctor, minutes, appointmentTime, number } = words;
  const late = minutes > 0;
  if (language === 'hi') {
    const yours = appointmentTime
      ? `आपका ${appointmentTime} का समय`
      : `आपका टोकन ${String(number)}`;
    const news = late
      ? `${doctor} आज लगभग ${String(minutes)} मिनट देर से देख रहे हैं। ${yours} भी देर से होगा।`
      : `${doctor} अब समय पर हैं। ${yours} पहले जैसा है, कृपया समय पर पहुँचें।`;
    return `${clinic}: ${news}${phone ? ` पूछने के लिए ${phone} पर फ़ोन करें।` : ''}`;
  }
  const yours = appointmentTime
    ? `your ${appointmentTime} appointment`
    : `your token ${String(number)}`;
  const news = late
    ? `${doctor} is running about ${String(minutes)} minutes late today. Expect ${yours} to be later too.`
    : `${doctor} is now on time. Please be there for ${yours} as before.`;
  return `${clinic}: ${news}${phone ? ` Questions: call ${phone}.` : ''}`;
}
