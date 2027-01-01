/** The one-page patient summary: allergies, history, current medicines and the last visit. */
import { z } from 'zod';

/** `no_known_allergies` is a person saying they asked and there are none. */
export const CLINICAL_KINDS = ['allergy', 'condition', 'medicine', 'no_known_allergies'] as const;
export type ClinicalKind = (typeof CLINICAL_KINDS)[number];
/** The kinds that name something and make up a list. */
export type ListedKind = Exclude<ClinicalKind, 'no_known_allergies'>;

/** Why an entry no longer stands: it was true and has ended, or it was never true. */
export const END_REASONS = ['stopped', 'mistake'] as const;
export type EndReason = (typeof END_REASONS)[number];

/** `not_recorded` is never shown as "no allergies". */
export type AllergyState = 'listed' | 'none_known' | 'not_recorded';

export const MAX_CLINICAL_NAME = 120;
export const MAX_CLINICAL_NOTE = 200;

const patientId = z.uuid();
const name = z.string().trim().min(2).max(MAX_CLINICAL_NAME);
const note = z
  .string()
  .trim()
  .max(MAX_CLINICAL_NOTE)
  .nullable()
  .default(null)
  .transform((text) => text || null);

export const addClinicalEntryInput = z.discriminatedUnion('kind', [
  z.strictObject({
    patientId,
    kind: z.enum(['allergy', 'condition', 'medicine']),
    name,
    note,
  }),
  z.strictObject({ patientId, kind: z.literal('no_known_allergies') }),
]);

export const endClinicalEntryInput = z.strictObject({
  entryId: z.uuid(),
  reason: z.enum(END_REASONS),
});

export interface ClinicalEntry {
  id: string;
  name: string;
  /** The reaction, the dose and timing, or since when. */
  note: string | null;
  recordedAt: string;
  recordedBy: string | null;
}

export interface EndedClinicalEntry extends ClinicalEntry {
  kind: ListedKind;
  reason: EndReason;
  endedAt: string;
  endedBy: string | null;
}

export interface LastVisit {
  date: string;
  doctor: string | null;
  branch: string | null;
}

export interface ClinicalSummary {
  allergies: {
    state: AllergyState;
    entries: ClinicalEntry[];
    /** Who last said there are none, when that is what stands. */
    asked: { at: string; by: string | null } | null;
  };
  medicines: ClinicalEntry[];
  conditions: ClinicalEntry[];
  /** Latest ended first. */
  ended: EndedClinicalEntry[];
  /** The last visit on which the patient was seen, and how many there have been. */
  lastVisit: LastVisit | null;
  visits: number;
}
