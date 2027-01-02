/** Photos of paper, straightened on the device and kept with what the device's checks said. */
import { z } from 'zod';
import { MAX_NOTE_SECTION } from './clinical.ts';
import type { Medicine } from './medicines.ts';
import { MAX_LINES, prescriptionLine } from './prescriptions.ts';

/** How the corners of the page were set: found by the device, moved by a person, or neither. */
export const EDGE_RESULTS = ['found', 'moved', 'not_found'] as const;
export const SHARPNESS_RESULTS = ['sharp', 'blurred', 'unchecked'] as const;
export const GLARE_RESULTS = ['none', 'found', 'unchecked'] as const;

/** The longer side of a kept page, in pixels: enough to read handwriting. */
export const PAGE_SIDE = 1800;
/** The kept picture, as base64 text. */
export const MAX_PAGE_IMAGE = 600_000;
export const MAX_PAGE_BODY = MAX_PAGE_IMAGE + 4 * 1024;

export const keepPageInput = z.strictObject({
  patientId: z.uuid(),
  /** The clinic's date on which it was photographed. */
  date: z.iso.date(),
  /** A JPEG. */
  image: z
    .string()
    .max(MAX_PAGE_IMAGE)
    .regex(/^\/9j\/[A-Za-z0-9+/]+={0,2}$/, 'That is not a photo.'),
  width: z.int().min(1).max(PAGE_SIDE),
  height: z.int().min(1).max(PAGE_SIDE),
  edges: z.enum(EDGE_RESULTS),
  sharpness: z.enum(SHARPNESS_RESULTS),
  glare: z.enum(GLARE_RESULTS),
});
export type KeepPage = z.infer<typeof keepPageInput>;

export const readPageInput = z.strictObject({ id: z.uuid() });
/** Ask for the writing on a page to be read. */
export const askReadingInput = readPageInput;

/** The page is of another patient, or of no use: nothing will be taken from it. */
export const setAsidePageInput = readPageInput;

const kept = z.array(z.string().max(MAX_NOTE_SECTION).nullable()).max(40);

/**
 * What the doctor made of a draft. Each list is in the draft's order; `null` leaves an item out.
 * `confirmed` names what the doctor ticked as checked against the paper (`reviewKeys`).
 */
export const pageReview = z.strictObject({
  note: z.strictObject({ complaints: kept, examination: kept, diagnosis: kept, plan: kept }),
  followUp: z.string().max(MAX_NOTE_SECTION).nullable(),
  medicines: z.array(prescriptionLine.nullable()).max(MAX_LINES + 10),
  confirmed: z.array(z.string().max(40)).max(500),
});
export type PageReview = z.infer<typeof pageReview>;

/** Room for a full page or a long dictation, checked, in any script. */
export const MAX_REVIEW_BODY = 256 * 1024;

export const usePageInput = z.strictObject({ id: z.uuid(), review: pageReview });

export const REVIEW_OUTCOMES = ['used', 'set_aside'] as const;
export type ReviewOutcome = (typeof REVIEW_OUTCOMES)[number];

export interface UsedPage {
  /** How many medicines went onto the prescription. */
  added: number;
  /** Medicines left as they were, being on the prescription already. */
  alreadyThere: string[];
}

export type PaperPageFacts = Pick<KeepPage, 'date' | 'width' | 'height' | 'sharpness' | 'glare'>;

export interface PaperPage extends PaperPageFacts {
  id: string;
  doctor: string | null;
  reading: PageReading;
  /** What was done with the page, on which of the clinic's dates and by whom. */
  review: { outcome: ReviewOutcome; date: string; doctor: string | null } | null;
}

export interface PaperPages {
  /** Latest first, without their pictures. */
  pages: PaperPage[];
  reader: ReaderState;
}

/** How sure the reader was. `unreadable`: something is written there, and it was left blank. */
export const FIELD_CONFIDENCE = ['high', 'medium', 'low', 'unreadable'] as const;

/** Where on the straightened page, as fractions of its width and height. */
const region = z.strictObject({
  left: z.number(),
  top: z.number(),
  right: z.number(),
  bottom: z.number(),
});
export type PageRegion = z.infer<typeof region>;

const draftField = z.strictObject({
  text: z.string(),
  confidence: z.enum(FIELD_CONFIDENCE),
  region: region.nullable(),
});
export type DraftField = z.infer<typeof draftField>;
const found = draftField.nullable();

const draftMedicine = z.strictObject({
  /** Always there: a medicine whose name was not read is a blank to fill in, never a guess. */
  name: draftField,
  strength: found,
  form: found,
  dose: found,
  frequency: found,
  duration: found,
  instructions: found,
});
export type DraftMedicine = z.infer<typeof draftMedicine>;

/** What was read from a page. A draft: no part of the record until a doctor makes it so. */
export const paperDraft = z.strictObject({
  date: found,
  complaints: z.array(draftField),
  examination: z.array(draftField),
  diagnosis: z.array(draftField),
  plan: z.array(draftField),
  vitals: z.array(draftField),
  medicines: z.array(draftMedicine),
  followUp: found,
  /** Something on the page is missing from the draft. */
  missed: z.boolean(),
});
export type PaperDraft = z.infer<typeof paperDraft>;

/**
 * Why a page was not read: the service declined, answered with nothing usable, rejected the
 * request (a wrong key, say), or stayed out of reach for days.
 */
export const READING_FAILURES = ['refused', 'unusable', 'rejected', 'gave_up'] as const;
export type ReadingFailure = (typeof READING_FAILURES)[number];

/** Why a medicine read from a page must be looked at before it is taken as that medicine. */
export const MATCH_DOUBTS = [
  'name_unread',
  'not_found',
  'name_differs',
  'look_alike',
  'generic_written',
  'strength_unread',
  'strength_not_written',
  'strength_differs',
  'strength_total',
  'form_unread',
  'form_differs',
  'several',
  'unsure_reading',
  /** Suggested because the doctor chose it before for this writing. */
  'learnt',
] as const;
export type MatchDoubt = (typeof MATCH_DOUBTS)[number];

export interface MatchCandidate {
  medicine: Medicine;
  /** Of the asking doctor's recent prescriptions for adults, how many had it. */
  times: number;
}

/** What in the catalogue a medicine read from a page may be. A suggestion, never a decision. */
export interface MedicineMatching {
  /** Only where name, strength and form as written allow it. */
  suggested: MatchCandidate | null;
  others: MatchCandidate[];
  /** With none, what was written names the suggestion and nothing else. */
  doubts: MatchDoubt[];
  /** Other names in the catalogue that could be taken for the one written. */
  lookAlikes: string[];
}

export type PageReading =
  | { status: 'none' | 'waiting' }
  | { status: 'failed'; why: ReadingFailure }
  | {
      status: 'read';
      demonstration: boolean;
      draft: PaperDraft;
      /**
       * What to fill in instead of what was read, going by the asking doctor's earlier
       * corrections, by the field's name in the review.
       */
      learnt: Record<string, string>;
      /** One for each medicine of the draft, in its order. */
      matches: MedicineMatching[];
      /** False: no medicine database is connected, and only the clinic's own list was searched. */
      databaseSearched: boolean;
    };

/** What this server can do with a page: the demonstration reader invents what it answers. */
export type ReaderState = 'ready' | 'demonstration' | 'not_set_up';
