/**
 * What a doctor must check before anything read from paper goes into the record. The reader's
 * confidence is its own opinion, so every part of a medicine is checked, however sure it was.
 */
import {
  MAX_LINES,
  MAX_NOTE_SECTION,
  NOTE_SECTIONS,
  type NoteText,
  type PageReview,
  type PaperDraft,
  type PrescriptionLine,
} from '@clinickel/contracts';
import { lineProblems } from '../prescribing/line.ts';
import { medicineKey } from '../prescribing/medicine.ts';

/** The parts of a medicine that must be checked, whether or not anything was read for them. */
const ALWAYS = ['medicine', 'dose', 'frequency', 'duration'] as const;

/** The names of everything in this review that needs a doctor's tick. */
export function reviewKeys(
  draft: PaperDraft,
  review: Pick<PageReview, 'note' | 'followUp' | 'medicines'>,
  /** Fields filled from earlier corrections: the paper does not say it, so each is ticked. */
  learnt: readonly string[] = [],
): string[] {
  const keys: string[] = [];
  for (const section of NOTE_SECTIONS) {
    draft[section].forEach((field, index) => {
      const kept = review.note[section][index] !== null;
      const key = `${section}.${String(index)}`;
      if (kept && (field.confidence !== 'high' || learnt.includes(key))) keys.push(key);
    });
  }
  const { followUp } = draft;
  if (followUp && followUp.confidence !== 'high' && review.followUp !== null) keys.push('followUp');
  draft.medicines.forEach((medicine, index) => {
    if (review.medicines[index] === null) return;
    for (const part of ALWAYS) keys.push(`medicines.${String(index)}.${part}`);
    if (medicine.instructions) keys.push(`medicines.${String(index)}.instructions`);
  });
  // Something on the paper is not in the draft: the doctor says they have looked for it.
  if (draft.missed) keys.push('missed');
  // A line the reader skipped without saying so is found only by counting.
  keys.push('complete');
  return keys;
}

export type ReviewProblem =
  /** The review is not of this draft. */
  'mismatch' | 'unconfirmed' | 'blank' | 'incomplete_line';

export function reviewProblem(
  draft: PaperDraft,
  review: PageReview,
  /** What `applyLearnt` offers the doctor. */
  learnt: Record<string, string> = {},
): ReviewProblem | undefined {
  const matches =
    NOTE_SECTIONS.every((section) => review.note[section].length === draft[section].length) &&
    review.medicines.length === draft.medicines.length &&
    (draft.followUp !== null || review.followUp === null);
  if (!matches) return 'mismatch';
  const texts = [...NOTE_SECTIONS.flatMap((section) => review.note[section]), review.followUp];
  if (texts.some((text) => text !== null && !text.trim())) return 'blank';
  if (review.medicines.some((line) => line && lineProblems(line).length > 0)) {
    return 'incomplete_line';
  }
  const ticked = new Set(review.confirmed);
  const taken = NOTE_SECTIONS.flatMap((section) =>
    review.note[section].flatMap((text, index) => {
      const key = `${section}.${String(index)}`;
      return text !== null && text === learnt[key] ? [key] : [];
    }),
  );
  return reviewKeys(draft, review, taken).every((key) => ticked.has(key))
    ? undefined
    : 'unconfirmed';
}

/** The note with what was read written under it. Null where a section would not hold it. */
export function addToNote(
  current: NoteText,
  review: Pick<PageReview, 'note' | 'followUp'>,
): NoteText | null {
  const next = { ...current };
  for (const section of NOTE_SECTIONS) {
    const more = review.note[section].filter((text) => text !== null).map((text) => text.trim());
    if (section === 'plan' && review.followUp !== null) more.push(review.followUp.trim());
    if (more.length === 0) continue;
    const before = next[section].trimEnd();
    next[section] = [...(before ? [before] : []), ...more].join('\n');
    if (next[section].length > MAX_NOTE_SECTION) return null;
  }
  return next;
}

/**
 * The lines with the page's medicines after them. One already on the prescription is not changed;
 * the same medicine twice on the page stays twice, as a doctor may write a tapering dose. Null
 * where there is no room.
 */
export function addReadLines(
  current: readonly PrescriptionLine[],
  read: PageReview['medicines'],
): {
  items: PrescriptionLine[];
  added: PrescriptionLine[];
  alreadyThere: PrescriptionLine[];
} | null {
  const there = new Set(current.map(medicineKey));
  const lines = read.filter((line) => line !== null);
  const added = lines.filter((line) => !there.has(medicineKey(line)));
  const alreadyThere = lines.filter((line) => there.has(medicineKey(line)));
  const items = [...current, ...added];
  return items.length > MAX_LINES ? null : { items, added, alreadyThere };
}
