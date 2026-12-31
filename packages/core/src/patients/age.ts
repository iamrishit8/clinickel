/**
 * Ages and dates of birth, as `YYYY-MM-DD` text. Many patients know their age but not their
 * date of birth, so an age is stored as an estimated date.
 */

export const OLDEST_AGE = 130;

/** Today's date where the clinics are, which near midnight is not the date in UTC. */
export const todayInIndia = (now: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);

const parts = (date: string) => date.split('-').map(Number) as [number, number, number];

/** Completed years on `today`. */
export function ageOn(dateOfBirth: string, today: string): number {
  const [year, month, day] = parts(dateOfBirth);
  const [nowYear, nowMonth, nowDay] = parts(today);
  const before = nowMonth < month || (nowMonth === month && nowDay < day);
  return nowYear - year - (before ? 1 : 0);
}

/** Completed months on `today`, for babies. */
export function monthsOn(dateOfBirth: string, today: string): number {
  const [year, month, day] = parts(dateOfBirth);
  const [nowYear, nowMonth, nowDay] = parts(today);
  return (nowYear - year) * 12 + nowMonth - month - (nowDay < day ? 1 : 0);
}

/** The date that makes someone `age` years old today. */
export function dateOfBirthFromAge(age: number, today: string): string {
  const [year] = parts(today);
  const monthDay = today.slice(4);
  // 29 February does not exist in every year.
  return `${String(year - age)}${monthDay === '-02-29' ? '-02-28' : monthDay}`;
}

export const isPlausibleDateOfBirth = (dateOfBirth: string, today: string) =>
  dateOfBirth <= today && ageOn(dateOfBirth, today) <= OLDEST_AGE;
