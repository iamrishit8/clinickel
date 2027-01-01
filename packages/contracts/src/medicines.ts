/** The medicine catalogue: what can be searched for, and what a clinic may add to it. */
import { z } from 'zod';

export const MEDICINE_FORMS = [
  'tablet',
  'capsule',
  'syrup',
  'suspension',
  'drops',
  'injection',
  'inhaler',
  'nasal_spray',
  'cream',
  'ointment',
  'gel',
  'lotion',
  'powder',
  'solution',
  'suppository',
  'other',
] as const;
export type MedicineForm = (typeof MEDICINE_FORMS)[number];

export const MAX_MEDICINE_NAME = 80;
export const MAX_STRENGTH = 30;
export const MAX_SALTS = 8;
export const MAX_MEDICINE_SEARCH = 80;

const words = (max: number) =>
  z
    .string()
    .transform((text) => text.trim().replace(/\s+/g, ' '))
    .pipe(z.string().max(max));

export const addMedicineInput = z.strictObject({
  /** None for a medicine known only by what is in it. */
  brand: words(MAX_MEDICINE_NAME)
    .nullable()
    .default(null)
    .transform((text) => text || null),
  salts: z
    .array(
      z.strictObject({
        name: words(MAX_MEDICINE_NAME).pipe(z.string().min(2)),
        /** Empty where there is no one figure, as for many vitamin mixtures. */
        strength: words(MAX_STRENGTH),
      }),
    )
    .min(1)
    .max(MAX_SALTS),
  form: z.enum(MEDICINE_FORMS),
});

export const removeMedicineInput = z.strictObject({ medicineId: z.uuid() });
export const searchMedicinesInput = z.strictObject({ text: z.string().max(MAX_MEDICINE_SEARCH) });

export interface Salt {
  name: string;
  strength: string;
}

export interface Medicine {
  id: string;
  brand: string | null;
  salts: Salt[];
  form: MedicineForm;
  /** Added by this clinic, or from the connected medicine database. */
  source: 'clinic' | 'reference';
}

export interface MedicineMatch extends Medicine {
  /** False when a word typed had to be respelled to find it. */
  exact: boolean;
}

/** The connected medicine database, if there is one. */
export interface ReferenceCatalogue {
  name: string;
  /** Invented data, never for treating anyone. */
  demonstration: boolean;
}

export interface MedicineSearchAnswer {
  reference: ReferenceCatalogue | null;
  results: MedicineMatch[];
  /** There are more than are shown. */
  more: boolean;
}

export interface ClinicMedicines {
  reference: ReferenceCatalogue | null;
  medicines: Medicine[];
}
