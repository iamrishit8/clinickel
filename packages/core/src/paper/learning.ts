/**
 * What a doctor's earlier reviews say about their writing: abbreviations they write out, words
 * the reader got wrong, and which medicine they meant by what is written. Worked out from the
 * reviews each time, so the latest one wins: putting the reading back is how to unlearn.
 * Everything learnt is offered pre-filled, to be ticked against the paper like anything else.
 *
 * Deliberately narrow, as a wrong rule would repeat itself: a dose is never learnt, no rule
 * brings in a figure that was not read, and only what looks like an abbreviation or a slip of
 * one letter is carried to other text.
 */
import {
  NOTE_SECTIONS,
  type DraftMedicine,
  type PageReview,
  type PaperDraft,
  type PrescriptionLine,
} from '@clinickel/contracts';
import { readDuration, readFrequency } from '../prescribing/line.ts';
import { medicineKey } from '../prescribing/medicine.ts';
import { distances } from '../prescribing/search.ts';

export interface PastReview {
  draft: PaperDraft;
  review: Pick<PageReview, 'note' | 'medicines'>;
  /** The patient was an adult of known age. */
  adult: boolean;
}

export interface LearntMedicine {
  /** `medicineKey` of what the doctor chose. */
  medicine: string;
  adult: boolean;
}

export interface Learnt {
  words: ReadonlyMap<string, string>;
  frequency: ReadonlyMap<string, string>;
  duration: ReadonlyMap<string, string>;
  /** By `writtenKey`. */
  medicines: ReadonlyMap<string, LearntMedicine>;
}

/** "x 5 days" and "for 5 days" as the length alone. */
export const durationTyped = (read: string) => read.replace(/^(x|×|for)\s*/i, '');

const plain = (text: string) =>
  text.normalize('NFKC').toLowerCase().replace(/\s+/g, '').replace(/\.+$/, '');

/** A medicine as written: name, strength and form together. Empty where no name was read. */
export function writtenKey({ name, strength, form }: DraftMedicine): string {
  if (!name.text) return '';
  return [name.text, strength?.text ?? '', form?.text ?? ''].map(plain).join('|');
}

const FILLERS = new Set(['a', 'an', 'and', 'of', 'on', 'the', 'to']);
const MAX_SHORT = 6;

const letters = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/**
 * `HTN` for hypertension, `h/o` for history of: the letters in order, beginning every word.
 * So "pain" is not short for "pain since Monday".
 */
export function isShortFor(short: string, long: string): boolean {
  const wanted = letters(short);
  const words = long
    .split(/[\s-]+/)
    .map(letters)
    .filter(Boolean);
  if (wanted.length < 2 || wanted.length > MAX_SHORT) return false;
  if (words.join('').length < wanted.length + 2) return false;
  const from = (at: number, index: number): boolean => {
    const word = words[index];
    if (word === undefined) return at === wanted.length;
    if (FILLERS.has(word) && from(at, index + 1)) return true;
    if (word[0] !== wanted[at]) return false;
    // This word takes the first letter, and any number of the next that it holds in order.
    let place = 1;
    for (let next = at + 1; ; next += 1) {
      if (from(next, index + 1)) return true;
      const letter = wanted[next];
      const found = letter === undefined ? -1 : word.indexOf(letter, place);
      if (found < 0) return false;
      place = found + 1;
    }
  };
  return from(0, 0);
}

/** Written as an abbreviation is: with a stroke or a stop, in capitals, or with no vowel. */
const abbreviated = (word: string) =>
  /[/.]/.test(word) || /^\p{Lu}{2,}\d*$/u.test(word) || !/[aeiouy]/i.test(word);

/**
 * One letter read wrongly inside a long word. The ends must agree, or "febrile" would learn to
 * be "afebrile".
 */
const slip = (read: string, meant: string) =>
  /^\p{L}{5,}$/u.test(read) &&
  /^\p{L}{5,}$/u.test(meant) &&
  read.slice(0, 2).toLowerCase() === meant.slice(0, 2).toLowerCase() &&
  read.at(-1)?.toLowerCase() === meant.at(-1)?.toLowerCase() &&
  distances(read.toLowerCase(), meant.toLowerCase()).whole === 1;

const figures = (text: string) => (text.match(/\d+/g) ?? []).join(' ');

const carries = (read: string, meant: string) =>
  figures(read) === figures(meant) &&
  ((abbreviated(read) && isShortFor(read, meant)) || slip(read, meant));

/** A word without the punctuation around it. */
function partsOf(token: string) {
  const [, before = '', rest = ''] = /^([([]*)(.*)$/s.exec(token) ?? [];
  const after = /[,;:)\]]*$/.exec(rest)?.[0] ?? '';
  let core = rest.slice(0, rest.length - after.length);
  // A stop that ends a sentence, not one of `b.d.`.
  const stop = core.endsWith('.') && !core.slice(0, -1).includes('.') ? '.' : '';
  core = core.slice(0, core.length - stop.length);
  return { before, core, after: stop + after };
}

const coresOf = (text: string) =>
  text
    .split(/\s+/)
    .map((token) => partsOf(token).core)
    .filter(Boolean);

/** Capitals with a vowel are only the abbreviation in capitals: `SOB`, not "sob". */
const wordKey = (word: string) =>
  /^\p{Lu}+$/u.test(word) && /[AEIOUY]/.test(word) ? word : word.toLowerCase();

/** Which words were kept as read, and which stretches were written otherwise. */
function differences(read: string[], meant: string[]) {
  const same = (i: number, j: number) => read[i]?.toLowerCase() === meant[j]?.toLowerCase();
  const table = Array.from({ length: read.length + 1 }, () =>
    new Array<number>(meant.length + 1).fill(0),
  );
  const common = (i: number, j: number) => table[i]?.[j] ?? 0;
  for (let i = read.length - 1; i >= 0; i -= 1) {
    for (let j = meant.length - 1; j >= 0; j -= 1) {
      const row = table[i];
      if (row) {
        row[j] = same(i, j)
          ? common(i + 1, j + 1) + 1
          : Math.max(common(i + 1, j), common(i, j + 1));
      }
    }
  }
  const kept: string[] = [];
  const changed: { from: string[]; to: string[] }[] = [];
  let hunk = { from: [] as string[], to: [] as string[] };
  const close = () => {
    if (hunk.from.length) changed.push(hunk);
    hunk = { from: [], to: [] };
  };
  let i = 0;
  let j = 0;
  while (i < read.length || j < meant.length) {
    if (i < read.length && j < meant.length && same(i, j)) {
      close();
      kept.push(read[i] ?? '');
      i += 1;
      j += 1;
    } else if (i < read.length && (j >= meant.length || common(i + 1, j) >= common(i, j + 1))) {
      hunk.from.push(read[i] ?? '');
      i += 1;
    } else {
      hunk.to.push(meant[j] ?? '');
      j += 1;
    }
  }
  close();
  return { kept, changed };
}

/** Shares the new words out among the old, as "k/c/o HTN" into its two meanings. */
function shareOut(from: string[], to: string[]): [string, string][] | undefined {
  const [first, ...rest] = from;
  if (first === undefined) return to.length ? undefined : [];
  for (let end = 1; end <= to.length; end += 1) {
    const meant = to.slice(0, end).join(' ');
    if (!carries(first, meant)) continue;
    const others = shareOut(rest, to.slice(end));
    if (others) return [[first, meant], ...others];
  }
  return undefined;
}

function learnWords(words: Map<string, string>, read: string, meant: string) {
  const { kept, changed } = differences(coresOf(read), coresOf(meant));
  for (const word of kept) words.delete(wordKey(word));
  for (const { from, to } of changed) {
    const pairs = shareOut(from, to);
    for (const word of from) words.delete(wordKey(word));
    for (const [word, meaning] of pairs ?? []) words.set(wordKey(word), meaning);
  }
}

const notUnderstood = {
  frequency: (read: string) => readFrequency(read)?.meaning.kind === 'words',
  duration: (read: string) => readDuration(durationTyped(read)) === undefined,
};

const durationWords = (duration: PrescriptionLine['duration']) => {
  if (duration === null) return '';
  return duration === 'continue' ? duration : `${String(duration.count)} ${duration.unit}`;
};

/**
 * A whole field, only where what was read means nothing to the app: "tds" made "bd" is a change
 * of mind, not a way of writing.
 */
function learnWhole(
  rules: Map<string, string>,
  part: keyof typeof notUnderstood,
  read: string,
  meant: string,
) {
  if (!read || !notUnderstood[part](read)) return;
  rules.delete(plain(read));
  // Only the figures it began with, in order: "5/7" may be 5 days, never 7.
  const known = figures(read);
  const added =
    known !== '' && !`${known} `.startsWith(`${figures(meant)} `) && figures(meant) !== '';
  if (meant && plain(meant) !== plain(read) && !added) rules.set(plain(read), meant);
}

/** From a doctor's used pages, oldest first. What was left out of a page says nothing. */
export function learnFrom(past: readonly PastReview[]): Learnt {
  const words = new Map<string, string>();
  const frequency = new Map<string, string>();
  const duration = new Map<string, string>();
  const medicines = new Map<string, LearntMedicine>();

  for (const { draft, review, adult } of past) {
    for (const section of NOTE_SECTIONS) {
      draft[section].forEach((field, index) => {
        const meant = review.note[section][index];
        if (field.text && typeof meant === 'string') learnWords(words, field.text, meant);
      });
    }
    draft.medicines.forEach((read, index) => {
      const line = review.medicines[index];
      if (!line) return;
      const key = writtenKey(read);
      if (key) {
        // Added as written: the doctor chose nothing from the catalogue.
        if (line.salts.length === 0) medicines.delete(key);
        else medicines.set(key, { medicine: medicineKey(line), adult });
      }
      if (read.instructions?.text) learnWords(words, read.instructions.text, line.instructions);
      learnWhole(frequency, 'frequency', read.frequency?.text ?? '', line.frequency);
      const length = durationWords(line.duration);
      learnWhole(duration, 'duration', read.duration?.text ?? '', length);
    });
  }
  return { words, frequency, duration, medicines };
}

const writtenOut = (text: string, words: Learnt['words']) =>
  text
    .split(/(\s+)/)
    .map((token) => {
      const { before, core, after } = partsOf(token);
      const meaning = core && (words.get(core) ?? words.get(core.toLowerCase()));
      return meaning ? `${before}${meaning}${after}` : token;
    })
    .join('');

/** What to fill in instead of what was read, by the field's name in the review (`reviewKeys`). */
export function applyLearnt(draft: PaperDraft, learnt: Learnt): Record<string, string> {
  const filled: Record<string, string> = {};
  const words = (key: string, read: string) => {
    const meant = writtenOut(read, learnt.words);
    if (meant !== read) filled[key] = meant;
  };
  for (const section of NOTE_SECTIONS) {
    draft[section].forEach((field, index) => words(`${section}.${String(index)}`, field.text));
  }
  draft.medicines.forEach((medicine, index) => {
    const at = `medicines.${String(index)}`;
    words(`${at}.instructions`, medicine.instructions?.text ?? '');
    for (const part of ['frequency', 'duration'] as const) {
      const read = medicine[part]?.text ?? '';
      const meant = read && notUnderstood[part](read) ? learnt[part].get(plain(read)) : undefined;
      if (meant) filled[`${at}.${part}`] = meant;
    }
  });
  return filled;
}
