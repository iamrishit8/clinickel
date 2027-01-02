/** Vital signs: weight, height, temperature, pulse, blood pressure and the like. */
import { z } from 'zod';

/** In the order they are asked for and shown. */
export const VITAL_MEASURES = [
  'weightKg',
  'heightCm',
  'headCm',
  'temperatureF',
  'pulse',
  'systolic',
  'diastolic',
  'spo2',
  'respiratory',
] as const;
export type VitalMeasure = (typeof VITAL_MEASURES)[number];

/**
 * What can be typed at all, to catch slips of the finger. These are not normal ranges: nothing
 * here says whether a reading is healthy. `step` is the smallest difference recorded.
 */
export const VITAL_LIMITS: Record<VitalMeasure, { min: number; max: number; step: number }> = {
  weightKg: { min: 0.3, max: 350, step: 0.01 },
  heightCm: { min: 20, max: 250, step: 0.1 },
  headCm: { min: 20, max: 70, step: 0.1 },
  temperatureF: { min: 85, max: 113, step: 0.1 },
  pulse: { min: 20, max: 300, step: 1 },
  systolic: { min: 40, max: 300, step: 1 },
  diastolic: { min: 20, max: 200, step: 1 },
  spo2: { min: 40, max: 100, step: 1 },
  respiratory: { min: 4, max: 150, step: 1 },
};

export type VitalValues = Record<VitalMeasure, number | null>;

/** How old a reading may be when it reaches the hub: long enough for any outage. */
export const VITALS_LATE_DAYS = 30;

const measure = (key: VitalMeasure) => {
  const { min, max, step } = VITAL_LIMITS[key];
  return z
    .number()
    .min(min)
    .max(max)
    .refine((value) => Math.abs(value / step - Math.round(value / step)) < 1e-6)
    .nullable()
    .default(null);
};

export const recordVitalsInput = z
  .strictObject({
    patientId: z.uuid(),
    /** When it was measured, which may be before it reaches the hub. */
    takenAt: z.iso.datetime(),
    weightKg: measure('weightKg'),
    heightCm: measure('heightCm'),
    headCm: measure('headCm'),
    temperatureF: measure('temperatureF'),
    pulse: measure('pulse'),
    systolic: measure('systolic'),
    diastolic: measure('diastolic'),
    spo2: measure('spo2'),
    respiratory: measure('respiratory'),
  })
  .refine((one) => VITAL_MEASURES.some((key) => one[key] !== null), 'Nothing was measured.')
  .refine(
    (one) => (one.systolic === null) === (one.diastolic === null),
    'Blood pressure needs both numbers.',
  )
  .refine(
    (one) => one.systolic === null || one.diastolic === null || one.diastolic < one.systolic,
    'The lower number must be below the upper one.',
  );
export type RecordVitals = z.input<typeof recordVitalsInput>;

/** A reading entered wrongly is struck out, never changed. */
export const strikeVitalsInput = z.strictObject({ readingId: z.uuid() });

export interface VitalReading {
  id: string;
  takenAt: string;
  recordedBy: string | null;
  values: VitalValues;
}

/** Latest first, without those struck out. */
export interface VitalsAnswer {
  readings: VitalReading[];
}
