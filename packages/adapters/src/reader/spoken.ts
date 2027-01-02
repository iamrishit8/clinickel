/**
 * Picking the medicines out of what a doctor dictated. What comes back is unchecked: `core` blanks
 * whatever the words do not bear out. Fails with `ReaderError`, as reading a page does.
 */
import type { MedicinePart, ReadCertainty } from './reader.ts';

export interface SpokenField {
  text: string;
  /** The words of the transcript it came from, copied exactly. */
  heard: string;
  certainty: ReadCertainty;
}

export interface RawSpokenReading {
  medicines: Record<MedicinePart, SpokenField>[];
  /** A medicine is spoken of that is not in the list. */
  missed: boolean;
}

export interface SpokenReader {
  model: string;
  /** Answers from a fixed list, for the simulator's recording. Never for real patients. */
  demonstration: boolean;
  /** The words only: nothing else about the patient goes with them. */
  read(transcript: string): Promise<RawSpokenReading>;
}
