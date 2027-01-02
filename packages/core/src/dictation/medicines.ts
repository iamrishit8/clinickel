/**
 * What is accepted from the reader of a dictation. A field stands only where the words it is said
 * to come from are in the transcript, so nothing is filled in that was never said.
 */
import type { DraftField, DraftMedicine, MedicineQuotes, PaperDraft } from '@clinickel/contracts';
import { MAX_READ_ITEMS, MAX_READ_TEXT } from '../paper/reading.ts';
import { spokenWords } from './score.ts';

type Part = keyof DraftMedicine;

export interface UncheckedSpokenField {
  text: string;
  heard: string;
  certainty: DraftField['confidence'] | 'absent';
}

export interface UncheckedSpoken {
  medicines: Record<Part, UncheckedSpokenField>[];
  missed: boolean;
}

/** Parts that are figures copied, not turned into notation as "how often" is. */
const FIGURES: ReadonlySet<Part> = new Set(['strength', 'dose', 'duration']);

const joined = (text: string) => ` ${spokenWords(text).join(' ')} `;
const figuresOf = (text: string): string[] => joined(text).match(/\d+(\.\d+)?/g) ?? [];
const blank = (): DraftField => ({ text: '', confidence: 'unreadable', region: null });

function fieldOf(part: Part, field: UncheckedSpokenField, transcript: string) {
  if (field.certainty === 'absent') return null;
  const text = field.text.replace(/\s+/g, ' ').trim().slice(0, MAX_READ_TEXT);
  const heard = field.heard.replace(/\s+/g, ' ').trim().slice(0, MAX_READ_TEXT);
  const quoted = spokenWords(heard).length > 0 && transcript.includes(joined(heard));
  const quote = quoted ? heard : '';
  const refused = { field: blank(), quote };
  if (field.certainty === 'unreadable') return refused;
  if (!text) return null;
  // A name is never put right or completed: it is in the words as it stands, or it is blank.
  if (!quoted || (part === 'name' && (text.includes('?') || !transcript.includes(joined(text))))) {
    return refused;
  }
  let confidence = text.includes('?') ? 'low' : field.certainty;
  if (FIGURES.has(part)) {
    const said = figuresOf(heard);
    const added = figuresOf(text).filter((figure) => !said.includes(figure));
    // Figures were said and these are not them; where none were, they were said in words.
    if (added.length > 0 && said.length > 0) return refused;
    if (added.length > 0) confidence = 'low';
  }
  if (confidence === 'high' && !joined(heard).includes(joined(text))) confidence = 'medium';
  return { field: { text, confidence, region: null } satisfies DraftField, quote };
}

export interface SpokenDraft {
  /** Medicines only, so that it is matched, checked and added as a page's are. */
  draft: PaperDraft;
  /** For each medicine, the words each part came from. */
  heard: MedicineQuotes[];
}

export function tidySpoken(reading: UncheckedSpoken, transcript: string): SpokenDraft {
  const words = joined(transcript);
  const heard: MedicineQuotes[] = [];
  const medicines = reading.medicines.slice(0, MAX_READ_ITEMS).flatMap((line) => {
    const quotes: MedicineQuotes = {};
    const take = (part: Part) => {
      const taken = fieldOf(part, line[part], words);
      if (taken?.quote) quotes[part] = taken.quote;
      return taken?.field ?? null;
    };
    const name = take('name');
    const rest = {
      strength: take('strength'),
      form: take('form'),
      dose: take('dose'),
      frequency: take('frequency'),
      duration: take('duration'),
      instructions: take('instructions'),
    };
    if (!name && Object.values(rest).every((part) => !part)) return [];
    heard.push(quotes);
    return [{ name: name ?? blank(), ...rest }];
  });
  const draft: PaperDraft = {
    date: null,
    complaints: [],
    examination: [],
    diagnosis: [],
    plan: [],
    vitals: [],
    medicines,
    followUp: null,
    missed: reading.missed || reading.medicines.length > MAX_READ_ITEMS,
  };
  return { draft, heard };
}
