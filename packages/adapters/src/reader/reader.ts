/** Reading the writing on a photographed page. What comes back is unchecked: `core` tidies it. */

export type ReadCertainty = 'high' | 'medium' | 'low' | 'unreadable' | 'absent';

/** One thing on the page: what it says, how sure the reader is, and where, in the photo's pixels. */
export interface ReadField {
  text: string;
  certainty: ReadCertainty;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const MEDICINE_PARTS = [
  'name',
  'strength',
  'form',
  'dose',
  'frequency',
  'duration',
  'instructions',
] as const;
export type MedicinePart = (typeof MEDICINE_PARTS)[number];

export interface RawReading {
  date: ReadField;
  complaints: ReadField[];
  examination: ReadField[];
  diagnosis: ReadField[];
  plan: ReadField[];
  vitals: ReadField[];
  medicines: Record<MedicinePart, ReadField>[];
  followUp: ReadField;
  /** Something written on the page is in none of the above. */
  missed: boolean;
}

export interface PageImage {
  /** A JPEG as base64 text. Nothing about the patient goes with it. */
  image: string;
  width: number;
  height: number;
}

export interface PageReader {
  /** Kept with each reading, so that accuracy can be traced to what produced it. */
  model: string;
  /** Answers with invented writing, whatever the photo shows. Never for real patients. */
  demonstration: boolean;
  read(page: PageImage): Promise<RawReading>;
}

/**
 * `unreachable` is worth trying again later; the others are not. The message never quotes the
 * page or the service, which may hold what was written.
 */
export type ReaderFailure = 'unreachable' | 'refused' | 'unusable' | 'rejected';

export class ReaderError extends Error {
  override readonly name = 'ReaderError';
  readonly failure: ReaderFailure;

  constructor(failure: ReaderFailure) {
    super(`The page was not read: ${failure}`);
    this.failure = failure;
  }
}
