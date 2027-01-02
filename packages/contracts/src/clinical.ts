/** The one-page patient summary (allergies, history, medicines, last visit) and visit notes. */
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

export interface PrescribedMedicine {
  /** The brand, or the salts where there is none. */
  name: string;
  salts: string[];
  /** The visit it was prescribed on, and by whom. */
  date: string;
  doctor: string | null;
  /** The day the course ends, or null where no length was given. */
  until: string | null;
}

export interface ClinicalSummary {
  allergies: {
    state: AllergyState;
    entries: ClinicalEntry[];
    /** Who last said there are none, when that is what stands. */
    asked: { at: string; by: string | null } | null;
  };
  medicines: ClinicalEntry[];
  /** From signed prescriptions, while their course runs. */
  prescribed: PrescribedMedicine[];
  conditions: ClinicalEntry[];
  /** Latest ended first. */
  ended: EndedClinicalEntry[];
  /** The last visit on which the patient was seen, and how many there have been. */
  lastVisit: LastVisit | null;
  visits: number;
  /** The latest visit note from before today. */
  lastNote: VisitNote | null;
  /** The latest date before today with handwriting no older than that note, which is not in it. */
  handwritingOn: string | null;
}

/** What a doctor writes about one visit. */
export const NOTE_SECTIONS = ['complaints', 'examination', 'diagnosis', 'plan'] as const;
export type NoteSection = (typeof NOTE_SECTIONS)[number];
export type NoteText = Record<NoteSection, string>;

export const MAX_NOTE_SECTION = 4000;

// Kept exactly as typed: the device compares what it sent with what it holds.
const section = z.string().max(MAX_NOTE_SECTION);
const noteText = z.strictObject({
  complaints: section,
  examination: section,
  diagnosis: section,
  plan: section,
});

export const saveVisitNoteInput = z.strictObject({
  patientId,
  /** The clinic's date of the visit. */
  date: z.iso.date(),
  /** The note as the doctor had it before changing it. */
  seen: noteText,
  note: noteText,
});
export type SaveVisitNote = z.infer<typeof saveVisitNoteInput>;

export interface VisitNote {
  date: string;
  doctor: string | null;
  text: NoteText;
}

export interface VisitNotes {
  /** The clinic's date, on which `mine` is written. */
  today: string;
  /** This doctor's note of today. Empty sections where nothing is written. */
  mine: NoteText;
  /** Every other note of this person, latest first. */
  earlier: VisitNote[];
}
