/**
 * Where a child's measurement lies among children of the same age and sex, by the WHO references.
 * It places a reading and judges nothing. Age is not corrected for premature birth.
 */
import type { Sex } from '../people.ts';
import {
  BMI_FOR_AGE,
  HEAD_FOR_AGE,
  HEIGHT_FOR_AGE,
  WEIGHT_FOR_AGE,
  type LmsTable,
} from './growth-data.ts';

export const GROWTH_MEASURES = ['weight', 'height', 'head', 'bmi'] as const;
export type GrowthMeasure = (typeof GROWTH_MEASURES)[number];

const TABLES: Record<GrowthMeasure, LmsTable> = {
  weight: WEIGHT_FOR_AGE,
  height: HEIGHT_FOR_AGE,
  head: HEAD_FOR_AGE,
  bmi: BMI_FOR_AGE,
};

export const DAYS_A_MONTH = 30.4375;
/** Beyond this no reference is used: 19 years. */
export const OLDEST_CHILD_DAYS = Math.round(228 * DAYS_A_MONTH);
/** Under this age a child is measured lying down (length), and standing after (height). */
export const LENGTH_UNDER_DAYS = 731;

export interface Child {
  sex: 'female' | 'male';
  dateOfBirth: string;
}

/** Why no growth chart can be drawn. An age worked out from years is too coarse for one. */
export type NoGrowth = 'sex' | 'birth_date' | 'adult';

export const ageInDays = (dateOfBirth: string, date: string) =>
  Math.round((Date.parse(date) - Date.parse(dateOfBirth)) / 86_400_000);

export function childFor(
  patient: { sex: Sex; dateOfBirth: string | null; dateOfBirthEstimated: boolean },
  today: string,
): Child | NoGrowth {
  const { sex, dateOfBirth, dateOfBirthEstimated } = patient;
  if (dateOfBirth && ageInDays(dateOfBirth, today) > OLDEST_CHILD_DAYS) return 'adult';
  if (!dateOfBirth || dateOfBirthEstimated) return 'birth_date';
  return sex === 'other' ? 'sex' : { sex, dateOfBirth };
}

interface Lms {
  l: number;
  m: number;
  s: number;
}

/** Null outside the ages the reference covers. */
export function lmsAt(measure: GrowthMeasure, sex: Child['sex'], day: number): Lms | null {
  const rows = TABLES[measure][sex];
  const after = rows.findIndex((row) => row[0] >= day);
  const high = rows[after];
  if (!high || day < 0) return null;
  const low = rows[after - 1] ?? high;
  const part = high[0] === low[0] ? 1 : (day - low[0]) / (high[0] - low[0]);
  const between = (i: 1 | 2 | 3) => low[i] + (high[i] - low[i]) * part;
  return { l: between(1), m: between(2), s: between(3) };
}

export const zScore = (value: number, { l, m, s }: Lms) =>
  l === 0 ? Math.log(value / m) / s : ((value / m) ** l - 1) / (l * s);

export const valueAt = (z: number, { l, m, s }: Lms) =>
  l === 0 ? m * Math.exp(s * z) : m * (1 + l * s * z) ** (1 / l);

/** The share of a normal population below `z`, in percent (Abramowitz and Stegun 26.2.17). */
export function centileOf(z: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const series =
    t *
    (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const tail = (Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI)) * series;
  return (z > 0 ? 1 - tail : tail) * 100;
}

/**
 * Where one measurement lies. Past three standard deviations the WHO works weight and BMI out
 * differently, so only the side is given there, not a figure.
 */
export type Standing = { centile: number; z: number } | { beyond: 'above' | 'below' };

export function standingOf(
  measure: GrowthMeasure,
  child: Child,
  date: string,
  value: number,
): Standing | null {
  const lms = lmsAt(measure, child.sex, ageInDays(child.dateOfBirth, date));
  if (!lms) return null;
  const z = zScore(value, lms);
  if (Math.abs(z) > 3) return { beyond: z > 0 ? 'above' : 'below' };
  return { centile: centileOf(z), z };
}

/** The percentile lines drawn, with the z-score of each. */
export const CENTILE_LINES = [
  { centile: 97, z: 1.880794 },
  { centile: 85, z: 1.036433 },
  { centile: 50, z: 0 },
  { centile: 15, z: -1.036433 },
  { centile: 3, z: -1.880794 },
] as const;

export interface GrowthChart {
  /** Ages in months along the bottom. */
  months: number[];
  /** One for each of `CENTILE_LINES`, its value at each of `months`. */
  lines: { centile: number; values: number[] }[];
}

/** The reference lines over the ages that show a child of `day` days, or null past its end. */
export function growthChart(
  measure: GrowthMeasure,
  sex: Child['sex'],
  day: number,
): GrowthChart | null {
  const last = Math.floor((TABLES[measure][sex].at(-1)?.[0] ?? 0) / DAYS_A_MONTH);
  if (day < 0 || day / DAYS_A_MONTH > last + 1) return null;
  const [from, to] = day <= 730 ? [0, 24] : day <= 1826 ? [0, 60] : [60, last];
  const step = to - from > 60 ? 3 : 1;
  const months: number[] = [];
  for (let month = from; month <= to; month += step) months.push(month);
  if (months.at(-1) !== to) months.push(to);
  const at = months.map((month) => lmsAt(measure, sex, Math.round(month * DAYS_A_MONTH)) as Lms);
  return {
    months,
    lines: CENTILE_LINES.map(({ centile, z }) => ({
      centile,
      values: at.map((lms) => valueAt(z, lms)),
    })),
  };
}
