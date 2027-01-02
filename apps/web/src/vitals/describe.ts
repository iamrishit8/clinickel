/** Vital signs in words, and as the series that are listed and plotted. */
import type { VitalValues } from '@clinickel/contracts';
import { bmiOf } from '@clinickel/core';
import { formatNumber, type Locale, type Messages } from '@clinickel/i18n';

export const VITAL_SERIES = [
  'weight',
  'height',
  'bmi',
  'temperature',
  'pressure',
  'pulse',
  'spo2',
  'respiratory',
  'head',
] as const;
export type VitalSeries = (typeof VITAL_SERIES)[number];

/** Symbols, written the same in every language. A count a minute is put in words. */
export const unitOf = (t: Messages, series: VitalSeries) =>
  ({
    weight: 'kg',
    height: 'cm',
    head: 'cm',
    temperature: '°F',
    pressure: 'mmHg',
    pulse: t.vitals.perMinute,
    spo2: '%',
    respiratory: t.vitals.perMinute,
    bmi: 'kg/m²',
  })[series];

/** A whole reading, or what is about to be sent, where what was not measured may be missing. */
type Values = { [K in keyof VitalValues]?: VitalValues[K] | undefined };

/** The numbers of one series in a reading: two for blood pressure, none where not measured. */
export function seriesValues(series: VitalSeries, values: Values): number[] {
  const all: Record<VitalSeries, readonly (number | null | undefined)[]> = {
    weight: [values.weightKg],
    height: [values.heightCm],
    head: [values.headCm],
    temperature: [values.temperatureF],
    pressure: [values.systolic, values.diastolic],
    pulse: [values.pulse],
    spo2: [values.spo2],
    respiratory: [values.respiratory],
    bmi: [bmiOf(values.weightKg ?? null, values.heightCm ?? null)],
  };
  const found = all[series];
  const numbers = found.filter((value): value is number => typeof value === 'number');
  return numbers.length === found.length ? numbers : [];
}

/** Such as "Weight 12.4 kg", or null where the reading did not measure it. */
export function seriesText(locale: Locale, t: Messages, series: VitalSeries, values: Values) {
  const numbers = seriesValues(series, values);
  if (numbers.length === 0) return null;
  const written = numbers.map((value) => formatNumber(locale, value)).join('/');
  return `${t.vitals.names[series]} ${written} ${unitOf(t, series)}`;
}

export const valuesInWords = (locale: Locale, t: Messages, values: Values) =>
  VITAL_SERIES.map((series) => seriesText(locale, t, series, values))
    .filter(Boolean)
    .join(' · ');
