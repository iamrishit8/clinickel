/** Registering, finding and merging patients. */
import { z } from 'zod';
import { mobileNumber } from './phone.ts';

/** The languages a patient can be written to in. Each name is written in its own language. */
export const PATIENT_LANGUAGES = {
  en: 'English',
  hi: 'हिन्दी',
  mr: 'मराठी',
  gu: 'ગુજરાતી',
  bn: 'বাংলা',
  pa: 'ਪੰਜਾਬੀ',
  or: 'ଓଡ଼ିଆ',
  as: 'অসমীয়া',
  ta: 'தமிழ்',
  te: 'తెలుగు',
  kn: 'ಕನ್ನಡ',
  ml: 'മലയാളം',
  ur: 'اردو',
} as const;
export type PatientLanguage = keyof typeof PATIENT_LANGUAGES;

export const SEXES = ['female', 'male', 'other'] as const;
export type Sex = (typeof SEXES)[number];

const details = {
  fullName: z
    .string()
    .trim()
    .transform((name) => name.replace(/\s+/g, ' '))
    .pipe(z.string().min(1).max(120)),
  phone: mobileNumber,
  sex: z.enum(SEXES),
  dateOfBirth: z.iso.date().nullable(),
  /** True when the date was worked out from an age. */
  dateOfBirthEstimated: z.boolean(),
  preferredLanguage: z.enum(Object.keys(PATIENT_LANGUAGES) as [PatientLanguage]),
};

export const patientDetailsInput = z.strictObject(details);
export type PatientDetails = z.output<typeof patientDetailsInput>;

export const registerPatientInput = z.strictObject({
  ...details,
  /** The likely duplicates that the person registering has seen and says are someone else. */
  notDuplicates: z.array(z.uuid()).max(50).default([]),
  /**
   * Made by the device, so that what it does next for this person, such as giving a token,
   * can name them before the hub has answered.
   */
  newPatientId: z.uuid().optional(),
});

export const updatePatientInput = z.strictObject({
  patientId: z.uuid(),
  ...details,
  /** The details as the person saw them before editing, so that only their changes are saved. */
  seen: patientDetailsInput,
});

export const findPatientsInput = z.strictObject({ search: z.string().trim().min(2).max(120) });

export const patientInput = z.strictObject({ patientId: z.uuid() });

/** Records a device showed from its own copy while the hub was out of reach. */
export const viewedOfflineInput = z.strictObject({
  views: z
    .array(z.strictObject({ patientId: z.uuid(), at: z.iso.datetime() }))
    .min(1)
    .max(100),
});

export const mergePatientsInput = z.strictObject({
  /** The record that goes on being used. */
  keepId: z.uuid(),
  /** The second record of the same person. */
  duplicateId: z.uuid(),
});

export interface PatientSummary extends PatientDetails {
  id: string;
  /** When the record was made: what tells two records of one person apart. */
  registeredAt: string;
}

export interface PatientMatch {
  patient: PatientSummary;
  strength: 'likely' | 'possible';
}

export interface PatientSearchResult {
  patients: PatientSummary[];
  /** More matched than are listed. */
  more: boolean;
}

export interface PatientProfile {
  /** The record in use. Asking for a merged record gives the one it was merged into. */
  patient: PatientSummary;
  /** Others registered under the same number. */
  family: PatientSummary[];
  duplicates: PatientMatch[];
  /** Records merged directly into this one, which can be separated again. */
  merged: PatientSummary[];
}
