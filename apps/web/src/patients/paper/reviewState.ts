/**
 * A doctor's review of a draft while it is being made: what they kept, changed and ticked. It is
 * held while the record is open, and nothing is saved until all of it is added at once.
 */
import type {
  Medicine,
  MedicineMatching,
  PageReview,
  PaperDraft,
  PrescriptionLine,
} from '@clinickel/contracts';
import { NOTE_SECTIONS, type NoteSection } from '@clinickel/contracts';
import {
  durationTyped,
  lineProblems,
  newId,
  readDuration,
  readFrequency,
  reviewKeys,
} from '@clinickel/core';

export interface TextItem {
  keep: boolean;
  text: string;
}

type Choice = Pick<Medicine, 'brand' | 'salts'> & { form: Medicine['form'] | null };

export interface Option extends Choice {
  value: string;
}

export const LINE_PARTS = ['dose', 'frequency', 'duration', 'instructions'] as const;
export type LinePart = (typeof LINE_PARTS)[number];

export type MedicineItem = Record<LinePart, string> & {
  id: string;
  keep: boolean;
  /** The chosen option's value, or empty. */
  chosen: string;
  options: Option[];
};

export interface ReviewState {
  note: Record<NoteSection, TextItem[]>;
  followUp: TextItem | null;
  medicines: MedicineItem[];
  confirmed: string[];
  /** What was filled from earlier corrections when the review began, by field. */
  learnt: Record<string, string>;
  /** An attempt to add was made: what is missing is pointed out. */
  tried: boolean;
}

export function startReview(
  draft: PaperDraft,
  matches: MedicineMatching[],
  followUpLine: (text: string) => string,
  learnt: Record<string, string>,
): ReviewState {
  const items = (section: NoteSection) =>
    draft[section].map((field, index) => ({
      keep: true,
      text: learnt[`${section}.${String(index)}`] ?? field.text,
    }));
  return {
    note: {
      complaints: items('complaints'),
      examination: items('examination'),
      diagnosis: items('diagnosis'),
      plan: items('plan'),
    },
    followUp: draft.followUp && {
      keep: true,
      text: draft.followUp.text ? followUpLine(draft.followUp.text) : '',
    },
    medicines: draft.medicines.map((medicine, index) => {
      const { suggested, others = [] } = matches[index] ?? {};
      const options: Option[] = [...(suggested ? [suggested] : []), ...others].map(
        ({ medicine: { id, brand, salts, form } }) => ({ value: id, brand, salts, form }),
      );
      const written = [medicine.name.text, medicine.strength?.text].filter(Boolean).join(' ');
      if (medicine.name.text) {
        options.push({ value: 'written', brand: written, salts: [], form: null });
      }
      const at = `medicines.${String(index)}`;
      return {
        id: newId(),
        keep: true,
        chosen: suggested?.medicine.id ?? '',
        options,
        dose: medicine.dose?.text ?? '',
        frequency: learnt[`${at}.frequency`] ?? medicine.frequency?.text ?? '',
        duration: learnt[`${at}.duration`] ?? durationTyped(medicine.duration?.text ?? ''),
        instructions: learnt[`${at}.instructions`] ?? medicine.instructions?.text ?? '',
      };
    }),
    confirmed: [],
    learnt,
    tried: false,
  };
}

function lineOf(item: MedicineItem): PrescriptionLine {
  const chosen = item.options.find((option) => option.value === item.chosen);
  return {
    id: item.id,
    brand: chosen?.brand ?? null,
    salts: chosen?.salts ?? [],
    form: chosen?.form ?? null,
    dose: item.dose.trim(),
    frequency: readFrequency(item.frequency)?.written ?? item.frequency.trim(),
    food: null,
    duration: readDuration(item.duration) ?? null,
    instructions: item.instructions.trim(),
  };
}

export function asReview(state: ReviewState): PageReview {
  const texts = (items: TextItem[]) => items.map((item) => (item.keep ? item.text : null));
  return {
    note: {
      complaints: texts(state.note.complaints),
      examination: texts(state.note.examination),
      diagnosis: texts(state.note.diagnosis),
      plan: texts(state.note.plan),
    },
    followUp: state.followUp?.keep ? state.followUp.text : null,
    medicines: state.medicines.map((item) => (item.keep ? lineOf(item) : null)),
    confirmed: state.confirmed,
  };
}

export type Problem = 'blank' | 'unticked' | 'medicine' | 'dose' | 'when' | 'duration';

/** What still stands in the way, by the field it is at, in the order the screen shows them. */
export function openProblems(draft: PaperDraft, state: ReviewState): Map<string, Problem> {
  const review = asReview(state);
  const problems = new Map<string, Problem>();
  const blank = (key: string, item: TextItem | null | undefined) => {
    if (item?.keep && !item.text.trim()) problems.set(key, 'blank');
  };
  for (const section of NOTE_SECTIONS) {
    state.note[section].forEach((item, index) => blank(`${section}.${String(index)}`, item));
  }
  state.medicines.forEach((item, index) => {
    const line = review.medicines[index];
    if (!line) return;
    const at = `medicines.${String(index)}`;
    for (const problem of lineProblems(line)) {
      if (problem === 'medicine_needed') problems.set(`${at}.medicine`, 'medicine');
      else if (problem.startsWith('dose')) problems.set(`${at}.dose`, 'dose');
      else problems.set(`${at}.frequency`, 'when');
    }
    if (readDuration(item.duration) === undefined) problems.set(`${at}.duration`, 'duration');
  });
  blank('followUp', state.followUp);
  const ticked = new Set(state.confirmed);
  for (const key of reviewKeys(draft, review, Object.keys(state.learnt))) {
    if (!ticked.has(key) && !problems.has(key)) problems.set(key, 'unticked');
  }
  return problems;
}
