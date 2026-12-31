/**
 * Whether two records may be the same person. It only ever suggests: a person decides.
 * A shared number alone means nothing, because families share one.
 */
import type { Sex } from '../people.ts';

export interface Identifying {
  fullName: string;
  phone: string;
  sex: Sex;
  dateOfBirth: string | null;
  dateOfBirthEstimated: boolean;
}

/** `likely` asks for a decision before a second record is made; `possible` only mentions it. */
export type MatchStrength = 'likely' | 'possible';

const TITLES = new Set([
  ...['mr', 'mrs', 'ms', 'miss', 'master', 'baby', 'dr', 'shri', 'shree', 'sri', 'smt'],
  ...['श्री', 'श्रीमती', 'कुमारी', 'डॉ'],
]);

/** The words of a name, without titles or punctuation. */
export function nameWords(name: string): string[] {
  const words = name
    .normalize('NFC')
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);
  const untitled = words.filter((word) => !TITLES.has(word));
  return untitled.length > 0 ? untitled : words;
}

/** Spellings that Indian names are commonly written with in English letters, made one. */
const fold = (word: string) =>
  word
    .replaceAll('aa', 'a')
    .replaceAll('ee', 'i')
    .replaceAll('oo', 'u')
    .replaceAll('w', 'v')
    .replaceAll('ph', 'f')
    .replace(/([bdgkt])h/g, '$1')
    .replace(/(.)\1/g, '$1');

/** At most one letter added, dropped or changed. */
function oneApart(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (long.length - short.length > 1) return false;
  let at = 0;
  while (at < short.length && short[at] === long[at]) at += 1;
  const rest = short.length === long.length ? at + 1 : at;
  return short.slice(rest) === long.slice(at + 1);
}

const sameWord = (a: string, b: string) => {
  const [x, y] = [fold(a), fold(b)];
  // Short names differ by one letter too often: Ram and Raj are two people.
  return x === y || (Math.min(x.length, y.length) >= 4 && x[0] === y[0] && oneApart(x, y));
};

const initialOf = (a: string, b: string) =>
  (a.length === 1 && b.startsWith(a)) || (b.length === 1 && a.startsWith(b));

export type NameLikeness = 'same' | 'similar' | 'different';

export function compareNames(a: string, b: string): NameLikeness {
  const [first, second] = [nameWords(a), nameWords(b)];
  if (first.map(fold).sort().join(' ') === second.map(fold).sort().join(' ')) return 'same';
  const [short, long] = first.length <= second.length ? [first, second] : [second, first];
  // The given name must agree: relatives share the rest.
  const [given = ''] = short;
  const [other = ''] = long;
  if (!sameWord(given, other) && !initialOf(given, other)) return 'different';
  const spare = long.slice(1);
  for (const word of short.slice(1)) {
    const found = spare.findIndex((one) => sameWord(word, one) || initialOf(word, one));
    if (found < 0) return 'different';
    spare.splice(found, 1);
  }
  return 'similar';
}

type BirthLikeness = 'same' | 'near' | 'unknown' | 'different';

function compareBirth(a: Identifying, b: Identifying): BirthLikeness {
  if (!a.dateOfBirth || !b.dateOfBirth) return 'unknown';
  if (a.dateOfBirthEstimated || b.dateOfBirthEstimated) {
    const years = Math.abs(Number(a.dateOfBirth.slice(0, 4)) - Number(b.dateOfBirth.slice(0, 4)));
    return years <= 2 ? 'near' : 'different';
  }
  if (a.dateOfBirth === b.dateOfBirth) return 'same';
  // One of year, month or day mistyped.
  const other = b.dateOfBirth.split('-');
  const agreeing = a.dateOfBirth.split('-').filter((part, i) => part === other[i]).length;
  return agreeing === 2 ? 'near' : 'different';
}

export function matchPatients(a: Identifying, b: Identifying): MatchStrength | undefined {
  if (a.sex !== b.sex && a.sex !== 'other' && b.sex !== 'other') return undefined;
  const name = compareNames(a.fullName, b.fullName);
  const birth = compareBirth(a, b);
  if (name === 'different') return undefined;
  // A changed or second number: only an exact name and an exact date are worth mentioning.
  if (a.phone !== b.phone) return name === 'same' && birth === 'same' ? 'possible' : undefined;
  if (birth === 'different') return undefined;
  if (name === 'same') return 'likely';
  return birth === 'same' ? 'likely' : 'possible';
}
