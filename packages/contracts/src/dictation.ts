/** Dictation: short recordings a doctor makes, written out for them to check. */
import { z } from 'zod';
import {
  pageReview,
  paperDraft,
  type DraftMedicine,
  type MedicineMatching,
  type PaperDraft,
} from './paper.ts';

/** Each recording is cut before this, within what speech services take at once. */
export const CLIP_SECONDS = 25;
/** One recording as base64 text: room for thirty seconds at 128 kbit/s. */
export const MAX_CLIP_AUDIO = 1_000_000;
export const MAX_CLIP_BODY = MAX_CLIP_AUDIO + 4 * 1024;

export const CLIP_TYPES = ['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/wav'] as const;
export type ClipType = (typeof CLIP_TYPES)[number];

export const transcribeClipInput = z.strictObject({
  patientId: z.uuid(),
  type: z.enum(CLIP_TYPES),
  audio: z
    .string()
    .min(1)
    .max(MAX_CLIP_AUDIO)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'That is not a recording.'),
});
export type TranscribeClip = z.infer<typeof transcribeClipInput>;

export interface Transcript {
  /** Empty where no speech was heard. A draft until the doctor has read it. */
  text: string;
  demonstration: boolean;
}

/** What this server can do with a recording: the demonstration invents what it answers. */
export interface DictationState {
  state: 'ready' | 'demonstration' | 'not_set_up';
  /** The same for picking medicines out of the words. */
  medicines: 'ready' | 'demonstration' | 'not_set_up';
}

/** Several minutes of speech. */
export const MAX_SPOKEN_TEXT = 6000;

export const findSpokenInput = z.strictObject({
  patientId: z.uuid(),
  /** The words as the doctor has checked them. */
  text: z.string().trim().min(1).max(MAX_SPOKEN_TEXT),
});

/** The words of the dictation that each part of a medicine came from. */
export type MedicineQuotes = Partial<Record<keyof DraftMedicine, string>>;

export interface SpokenMedicines {
  /** Medicines only. A draft: nothing of it is on a prescription. */
  draft: PaperDraft;
  /** One for each medicine of the draft, in its order, as `matches` is. */
  heard: MedicineQuotes[];
  matches: MedicineMatching[];
  databaseSearched: boolean;
  demonstration: boolean;
}

/** What the doctor made of it. The draft says what had to be ticked. */
export const addSpokenInput = z.strictObject({
  patientId: z.uuid(),
  draft: paperDraft,
  review: pageReview,
});
