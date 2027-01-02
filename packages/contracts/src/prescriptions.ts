/** A doctor's prescription for one visit: its lines, and what the patient is advised. */
import { z } from 'zod';
import { MAX_MEDICINE_NAME, MAX_SALTS, MAX_STRENGTH, MEDICINE_FORMS } from './medicines.ts';
import type { MedicineForm, Salt } from './medicines.ts';
import { MAX_OVERRIDES, safetyOverride, type SafetyOverride, type SafetyReport } from './safety.ts';
import type { Sex } from './patients.ts';

export const FOOD_TIMINGS = ['before_food', 'after_food', 'with_food', 'empty_stomach'] as const;
export type FoodTiming = (typeof FOOD_TIMINGS)[number];

export const DURATION_UNITS = ['days', 'weeks', 'months'] as const;
export type DurationUnit = (typeof DURATION_UNITS)[number];

export const MAX_LINES = 30;
export const MAX_DOSE = 40;
export const MAX_FREQUENCY = 60;
export const MAX_INSTRUCTIONS = 200;
export const MAX_ADVICE = 1000;

const text = (max: number) => z.string().trim().max(max);

export const prescriptionLine = z.strictObject({
  /** Made on the device, to tell lines apart while editing. */
  id: z.uuid(),
  /** Copied from the catalogue, never a pointer to it. A typed name is a brand with no salts. */
  brand: text(MAX_MEDICINE_NAME).min(1).nullable(),
  salts: z
    .array(z.strictObject({ name: text(MAX_MEDICINE_NAME), strength: text(MAX_STRENGTH) }))
    .max(MAX_SALTS),
  /** Null for a typed name, whose form is not known. */
  form: z.enum(MEDICINE_FORMS).nullable(),
  /** How much each time. */
  dose: text(MAX_DOSE),
  /** `1-0-1`, `BD`, `SOS`, or the doctor's own words. */
  frequency: text(MAX_FREQUENCY),
  food: z.enum(FOOD_TIMINGS).nullable(),
  /** Null where none was given. */
  duration: z
    .union([
      z.literal('continue'),
      z.strictObject({ count: z.int().min(1).max(365), unit: z.enum(DURATION_UNITS) }),
    ])
    .nullable(),
  instructions: text(MAX_INSTRUCTIONS),
});

export const prescription = z.strictObject({
  items: z.array(prescriptionLine).max(MAX_LINES),
  advice: z.string().max(MAX_ADVICE),
  overrides: z.array(safetyOverride).max(MAX_OVERRIDES).optional(),
});

export const checkPrescriptionInput = z.strictObject({
  patientId: z.uuid(),
  /** The lines on screen, saved or not. */
  items: z.array(prescriptionLine).max(MAX_LINES),
  /** Raised by the screen to ask again after the patient's record changed. */
  revision: z.int().min(0).optional(),
});

export const savePrescriptionInput = z.strictObject({
  patientId: z.uuid(),
  date: z.iso.date(),
  /** The prescription as the doctor had it before their changes. */
  seen: prescription,
  prescription,
});

export const signPrescriptionInput = z.strictObject({
  patientId: z.uuid(),
  date: z.iso.date(),
  /** What the doctor is looking at. Anything else saved meanwhile is not signed. */
  prescription,
  /** The safety findings that were on screen (`findingsOf`). One not among them stops signing. */
  checked: z.array(z.string().max(4000)).max(500),
});

export interface PrescriptionLine {
  id: string;
  brand: string | null;
  salts: Salt[];
  form: MedicineForm | null;
  dose: string;
  frequency: string;
  food: FoodTiming | null;
  duration: 'continue' | { count: number; unit: DurationUnit } | null;
  instructions: string;
}

export interface Prescription {
  items: PrescriptionLine[];
  advice: string;
  /** Reasons given for prescribing in spite of a warning. Left out where there are none. */
  overrides?: SafetyOverride[] | undefined;
}

/** What is printed around the medicines, as it stood when signed. */
export interface PrescriptionSheet {
  clinic: { name: string; tagline: string | null; footer: string | null };
  branches: {
    name: string;
    address: string;
    city: string;
    state: string;
    pinCode: string;
    phone: string;
  }[];
  doctor: { name: string; registrationNumber: string; qualifications: string | null };
  patient: { name: string; sex: Sex; dateOfBirth: string | null; dateOfBirthEstimated: boolean };
  /** A child's weight and the day it was measured. Absent when none was measured lately. */
  weight?: { kg: number; date: string };
}

/** One signed version. It never changes: a correction is signed as the next version. */
export interface SignedPrescription {
  id: string;
  /** The date of the visit it was written for. */
  date: string;
  version: number;
  signedAt: string;
  prescription: Prescription;
  /** What the safety check found, and could not look at, when it was signed. */
  safety: SafetyReport;
  sheet: PrescriptionSheet;
}

export interface Prescriptions {
  /** The date in India, which a new prescription is for. */
  today: string;
  /** The asking doctor's prescription for today, empty if none. */
  mine: Prescription;
  /** Other visits: the latest signed version, or what was written and never signed. */
  earlier: { date: string; doctor: string | null; signed: boolean; prescription: Prescription }[];
  /** Every signed version, latest first. `current` is the latest of its visit and doctor. */
  signed: (SignedPrescription & { current: boolean; mine: boolean })[];
}
