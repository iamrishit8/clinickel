/** Which readings stand, and what is worked out from them. */
import {
  VITAL_LIMITS,
  VITAL_MEASURES,
  VITALS_LATE_DAYS,
  type VitalValues,
} from '@clinickel/contracts';

/** A clock a little ahead of the hub's is not an error. */
const CLOCK_SLACK_MS = 10 * 60_000;

export const takenAtAllowed = (takenAt: Date, now: Date) =>
  takenAt.getTime() <= now.getTime() + CLOCK_SLACK_MS &&
  takenAt.getTime() >= now.getTime() - VITALS_LATE_DAYS * 86_400_000;

/** Rows of a ledger: one that names another strikes it out, and says nothing itself. */
export function standingReadings<Row extends { id: string; strikesId: string | null }>(
  rows: readonly Row[],
): Row[] {
  const struck = new Set(rows.map((row) => row.strikesId));
  return rows.filter((row) => row.strikesId === null && !struck.has(row.id));
}

export const emptyVitals = () =>
  Object.fromEntries(VITAL_MEASURES.map((key) => [key, null])) as VitalValues;

/** What was typed, as a number that can be recorded: null when blank, undefined when it cannot. */
export function readVital(key: keyof typeof VITAL_LIMITS, text: string) {
  const typed = text.trim().replace(',', '.');
  if (typed === '') return null;
  const { min, max, step } = VITAL_LIMITS[key];
  const value = Number(typed);
  const whole = Math.abs(value / step - Math.round(value / step)) < 1e-6;
  return value >= min && value <= max && whole ? value : undefined;
}

/** Body mass index to one decimal. */
export function bmiOf(weightKg: number | null, heightCm: number | null): number | null {
  if (weightKg === null || heightCm === null) return null;
  return Math.round((weightKg / (heightCm / 100) ** 2) * 10) / 10;
}

/** Below this age the prescription carries the patient's weight, as doses go by it. */
export const WEIGHT_ON_PRESCRIPTION_UNDER = 18;
/** A weight older than this is not printed: a child will have grown. */
export const WEIGHT_RECENT_DAYS = 30;

/** The latest weight measured in the days up to and including `date` (yyyy-mm-dd, in India). */
export function weightFor(
  readings: readonly { date: string; weightKg: number | null }[],
  date: string,
): { kg: number; date: string } | null {
  const since = new Date(Date.parse(date) - WEIGHT_RECENT_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10);
  // Latest first, as they are read.
  const found = readings.find(
    (one) => one.weightKg !== null && one.date <= date && one.date >= since,
  );
  return found?.weightKg == null ? null : { kg: found.weightKg, date: found.date };
}
