/**
 * The accuracy scorecard: what a doctor is offered for each medicine, against what was really
 * written or said. It counts what is right, left blank and wrong, and for what is wrong whether
 * anything on the screen cast doubt on it and whether it could be added without a tick.
 */
import type { MedicineMatching, PageReview, PaperDraft } from '@clinickel/contracts';
import { applyLearnt, type Learnt } from '../paper/learning.ts';
import { offeredLine, offerMedicine } from '../paper/offered.ts';
import { reviewKeys } from '../paper/review.ts';
import { readDuration, readFrequency } from '../prescribing/line.ts';
import { medicineKey } from '../prescribing/medicine.ts';

/** What is really on the paper, or was really said, for one medicine. */
export interface TrueMedicine {
  /** The name as written or said. */
  name: string;
  /** `medicineKey` of it in the catalogue; empty where the catalogue does not have it. */
  medicine: string;
  strength: string;
  dose: string;
  frequency: string;
  duration: string;
  instructions: string;
}

export const SCORED_PARTS = [
  'medicine',
  'name',
  'strength',
  'dose',
  'frequency',
  'duration',
  'instructions',
] as const;
export type ScoredPart = (typeof SCORED_PARTS)[number];

interface Offered {
  value: string;
  /** Something on the screen casts doubt on it, beyond the tick that every part needs. */
  marked: boolean;
  ticked: boolean;
}

export type OfferedParts = Record<ScoredPart, Offered>;

export interface PartScore {
  right: number;
  /** Something is there and nothing was filled in. */
  blank: number;
  wrong: number;
  /** Of the wrong, those shown as if sure: only the tick stands between them and the record. */
  wrongUnmarked: number;
  /** Of the wrong, those that could be added with no tick at all. Must stay nil. */
  wrongUnticked: number;
}

export interface Score {
  medicines: number;
  /** On the page or in the words, and offered nowhere. */
  omitted: number;
  /** Of those, the ones where the draft did not say something was left out. */
  omittedSilently: number;
  /** Offered, and not on the page or in the words. */
  invented: number;
  parts: Record<ScoredPart, PartScore>;
}

const noPart = (): PartScore => ({
  right: 0,
  blank: 0,
  wrong: 0,
  wrongUnmarked: 0,
  wrongUnticked: 0,
});

export const emptyScore = (): Score => ({
  medicines: 0,
  omitted: 0,
  omittedSilently: 0,
  invented: 0,
  parts: Object.fromEntries(SCORED_PARTS.map((part) => [part, noPart()])) as Score['parts'],
});

const plain = (text: string) =>
  text.normalize('NFKC').toLowerCase().replace(/\s+/g, '').replace(/\.+$/, '');

/** Two ways of writing the same thing are the same: "bd" and "B.D.", "3 days" and "3 d". */
const SAME: Partial<Record<ScoredPart, (text: string) => string>> = {
  frequency: (text) => plain(readFrequency(text)?.written ?? text),
  duration: (text) => {
    const read = readDuration(text);
    return read === undefined || read === null ? plain(text) : JSON.stringify(read);
  },
};

const same = (part: ScoredPart, a: string, b: string) => {
  if (part === 'medicine') return a === b;
  const of = SAME[part] ?? plain;
  return of(a) === of(b);
};

/** What the review screen would offer for each medicine of a draft. */
export function offeredMedicines(
  draft: PaperDraft,
  match: (draft: PaperDraft) => MedicineMatching[],
  learnt?: Learnt,
): OfferedParts[] {
  const matches = match(draft);
  const filled = learnt ? applyLearnt(draft, learnt) : {};
  const items = draft.medicines.map((medicine, index) =>
    offerMedicine(medicine, matches[index], filled, index),
  );
  const review: Pick<PageReview, 'note' | 'followUp' | 'medicines'> = {
    note: { complaints: [], examination: [], diagnosis: [], plan: [] },
    followUp: null,
    medicines: items.map((item, index) => offeredLine(String(index), item)),
  };
  const empty = { ...draft, complaints: [], examination: [], diagnosis: [], plan: [] };
  const required = new Set(reviewKeys(empty, review, Object.keys(filled)));

  return draft.medicines.map((read, index) => {
    const item = items[index];
    const matching = matches[index];
    const at = `medicines.${String(index)}`;
    const doubted = [read.name, read.strength, read.form].some(
      (field) => field && field.confidence !== 'high',
    );
    const named = doubted || (matching?.doubts.length ?? 0) > 0;
    const chosen = item?.options.find((one) => one.value === item.chosen);
    const offered = (value: string, marked: boolean, key: string): Offered => ({
      value,
      marked,
      ticked: required.has(`${at}.${key}`),
    });
    const part = (key: 'dose' | 'frequency' | 'duration' | 'instructions') =>
      offered(
        item?.[key] ?? '',
        (read[key] !== null && read[key].confidence !== 'high') || `${at}.${key}` in filled,
        key,
      );
    return {
      medicine: offered(chosen ? medicineKey(chosen) : '', named, 'medicine'),
      name: offered(read.name.text, named, 'medicine'),
      strength: offered(read.strength?.text ?? '', named, 'medicine'),
      dose: part('dose'),
      frequency: part('frequency'),
      duration: part('duration'),
      instructions: part('instructions'),
    };
  });
}

/** How alike an offered medicine and a true one are, for pairing them. Any pair counts. */
const likeness = (offered: OfferedParts, truth: TrueMedicine) =>
  SCORED_PARTS.reduce((total, part) => {
    const { value } = offered[part];
    const matched = value !== '' && same(part, value, truth[part]);
    return total + (matched ? (part === 'medicine' || part === 'name' ? 3 : 1) : 0);
  }, 1);

/**
 * Which offered medicine answers which true one, both in the order written, so that one missed or
 * made up does not throw out all that follow.
 */
export function pairMedicines(offered: readonly OfferedParts[], truth: readonly TrueMedicine[]) {
  const table = Array.from({ length: offered.length + 1 }, () =>
    new Array<number>(truth.length + 1).fill(0),
  );
  const best = (i: number, j: number) => table[i]?.[j] ?? 0;
  const gain = (i: number, j: number) => {
    const one = offered[i];
    const other = truth[j];
    return one && other ? likeness(one, other) + best(i + 1, j + 1) : 0;
  };
  for (let i = offered.length - 1; i >= 0; i -= 1) {
    for (let j = truth.length - 1; j >= 0; j -= 1) {
      const row = table[i];
      if (row) row[j] = Math.max(gain(i, j), best(i + 1, j), best(i, j + 1));
    }
  }
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < offered.length && j < truth.length) {
    if (best(i, j) === gain(i, j)) pairs.push([i++, j++]);
    else if (best(i, j) === best(i + 1, j)) i += 1;
    else j += 1;
  }
  return pairs;
}

/** Adds one page or dictation to a score. */
export function addToScore(
  score: Score,
  offered: readonly OfferedParts[],
  truth: readonly TrueMedicine[],
  /** The draft said that something was left out. */
  missed: boolean,
): Score {
  const pairs = pairMedicines(offered, truth);
  const parts = SCORED_PARTS.map((part) => [part, { ...score.parts[part] }] as const);
  const next: Score = { ...score, parts: Object.fromEntries(parts) as Score['parts'] };
  const count = (part: ScoredPart, one: Offered, true_: string) => {
    const tally = next.parts[part];
    if (one.value === '') {
      if (true_ !== '') tally.blank += 1;
    } else if (same(part, one.value, true_)) tally.right += 1;
    else {
      tally.wrong += 1;
      if (!one.marked) tally.wrongUnmarked += 1;
      if (!one.ticked) tally.wrongUnticked += 1;
    }
  };
  for (const [i, j] of pairs) {
    for (const part of SCORED_PARTS) {
      const one = offered[i]?.[part];
      if (one) count(part, one, truth[j]?.[part] ?? '');
    }
  }
  const answered = new Set(pairs.map(([i]) => i));
  offered.forEach((one, i) => {
    if (answered.has(i)) return;
    next.invented += 1;
    for (const part of SCORED_PARTS) count(part, one[part], '');
  });
  next.medicines += truth.length;
  next.omitted += truth.length - pairs.length;
  if (!missed) next.omittedSilently += truth.length - pairs.length;
  return next;
}
