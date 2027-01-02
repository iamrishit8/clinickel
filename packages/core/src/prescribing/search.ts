/**
 * Finding a medicine from what was typed, misspelt or not. Words are matched as they are being
 * typed, by their beginnings. Figures are never respelt: 500 must not find 650.
 */
import type { Medicine, MedicineMatch } from '@clinickel/contracts';
import { describeSalts, medicineKey } from './medicine.ts';

const wordsOf = (text: string): string[] =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .match(/\p{L}[\p{L}\p{M}]*|\d+(?:\.\d+)?/gu) ?? [];

const isFigure = (word: string) => /^\d/.test(word);

/** Letters that may be wrong in a word of this length. Short words must be right. */
export const allowedErrors = (length: number) => (length < 4 ? 0 : length < 6 ? 1 : 2);

/**
 * Edits from `typed` to `word` and to its nearest beginning: a letter added, dropped or changed,
 * or two swapped, counts one each.
 */
export function distances(typed: string, word: string) {
  // Every place read below has been written; the fallback only satisfies the compiler.
  const read = (row: number[], j: number) => row[j] ?? Infinity;
  let before: number[] = [];
  let last = Array.from({ length: word.length + 1 }, (_, i) => i);
  for (let i = 1; i <= typed.length; i++) {
    const row = [i];
    for (let j = 1; j <= word.length; j++) {
      const same = typed[i - 1] === word[j - 1];
      let cost = Math.min(
        read(last, j) + 1,
        read(row, j - 1) + 1,
        read(last, j - 1) + (same ? 0 : 1),
      );
      if (i > 1 && j > 1 && typed[i - 1] === word[j - 2] && typed[i - 2] === word[j - 1]) {
        cost = Math.min(cost, read(before, j - 2) + 1);
      }
      row.push(cost);
    }
    before = last;
    last = row;
  }
  return { whole: read(last, word.length), beginning: Math.min(...last) };
}

/** 0 for the word itself, 1 for its beginning, 2 and up for respellings; or no match. */
function wordCost(typed: string, word: string): number | undefined {
  if (word === typed) return 0;
  if (word.startsWith(typed)) return 1;
  if (isFigure(typed) || isFigure(word)) return undefined;
  const allowed = allowedErrors(typed.length);
  if (allowed === 0 || word.length < typed.length - allowed) return undefined;
  const { whole, beginning } = distances(typed, word);
  if (beginning > allowed) return undefined;
  return 2 * beginning + (whole === beginning ? 0 : 1);
}

/** Where a word was found: a brand counts for more than a salt, and a salt than the rest. */
const BRAND = 0;
const SALT = 1;
const REST = 2;

interface Found {
  medicine: Medicine;
  /** What it is listed under, worked out once. */
  name: string;
  exact: boolean;
  score: number;
}

export interface MedicineIndex {
  find(typed: readonly string[]): Found[];
}

const nameOf = ({ brand, salts, form }: Medicine) =>
  `${brand ?? ''} ${describeSalts(salts)} ${form}`;

/** Worth building once for a large catalogue: each distinct word is compared only once. */
export function createMedicineIndex(medicines: readonly Medicine[]): MedicineIndex {
  const words = new Map<string, { medicine: Medicine; field: number }[]>();
  const names = new Map<Medicine, string>();
  for (const medicine of medicines) {
    names.set(medicine, nameOf(medicine));
    const add = (word: string, field: number) => {
      const list = words.get(word) ?? [];
      list.push({ medicine, field });
      words.set(word, list);
    };
    const brand = wordsOf(medicine.brand ?? '');
    for (const word of brand) add(word, BRAND);
    // So that a name in two parts is found when typed as one.
    if (brand.length > 1) add(brand.join(''), BRAND);
    for (const salt of medicine.salts) {
      for (const word of wordsOf(salt.name)) add(word, SALT);
      for (const word of wordsOf(salt.strength)) add(word, REST);
    }
    for (const word of wordsOf(medicine.form)) add(word, REST);
  }

  /** Each medicine holding something like this word, with its best score for it. */
  function lookUp(typed: string) {
    const best = new Map<Medicine, number>();
    for (const [word, places] of words) {
      const cost = wordCost(typed, word);
      if (cost === undefined) continue;
      for (const { medicine, field } of places) {
        const score = cost * 10 + field;
        if (score < (best.get(medicine) ?? Infinity)) best.set(medicine, score);
      }
    }
    return best;
  }

  return {
    find(typed) {
      const perWord = typed.map(lookUp);
      const found: Found[] = [];
      for (const medicine of perWord[0]?.keys() ?? []) {
        const scores = perWord.flatMap((best) => best.get(medicine) ?? []);
        if (scores.length < perWord.length) continue;
        found.push({
          medicine,
          name: names.get(medicine) ?? '',
          // A respelling costs 2 or more.
          exact: scores.every((score) => score < 20),
          score: scores.reduce((sum, score) => sum + score, 0),
        });
      }
      return found;
    },
  };
}

const collator = new Intl.Collator('en', { numeric: true });

const byRank = (a: Found, b: Found) =>
  Number(b.exact) - Number(a.exact) ||
  a.score - b.score ||
  Number(a.medicine.source !== 'clinic') - Number(b.medicine.source !== 'clinic') ||
  a.medicine.salts.length - b.medicine.salts.length ||
  collator.compare(a.name, b.name);

const matchOf = ({ medicine, exact }: Found): MedicineMatch => ({ ...medicine, exact });

/** The best matches in all the indexes together. Every word typed must be found. */
export function searchMedicines(
  indexes: readonly MedicineIndex[],
  text: string,
  limit = 20,
): { results: MedicineMatch[]; more: boolean } {
  const typed = wordsOf(text);
  // One letter would list half the catalogue.
  if (typed.join('').length < 2) return { results: [], more: false };
  const ranked = indexes.flatMap((index) => index.find(typed)).sort(byRank);
  // Only as far as the limit: a whole large catalogue need not be compared.
  const shown = new Map<string, Found>();
  for (const found of ranked) {
    const key = medicineKey(found.medicine);
    if (shown.has(key)) continue;
    if (shown.size === limit) return { results: [...shown.values()].map(matchOf), more: true };
    shown.set(key, found);
  }
  return { results: [...shown.values()].map(matchOf), more: false };
}
