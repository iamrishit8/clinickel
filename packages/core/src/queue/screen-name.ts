/** What of a patient's name a waiting room may see. */

/** Words before a name that are not part of it, in the two languages names are typed in. */
const TITLES = new Set(
  'mr mrs ms miss mx dr shri sri smt km kumari master md mohd श्री श्रीमती कुमारी डॉ'.split(' '),
);
/** What follows these names a relative, not the patient. */
const RELATIVE = /(^|\s)(baby of|son of|daughter of|wife of|[bcdsw]\s*\/\s*o)(?=\s|\.|:|$)/iu;

const letters = (word: string) => [...new Intl.Segmenter().segment(word)].map((one) => one.segment);

/**
 * A first name and the initial of one other, such as "Sunita S.". Null when nothing safe is left
 * to show, and the token number must do.
 */
export function screenName(fullName: string): string | null {
  const own = fullName.split(RELATIVE)[0] ?? '';
  const words = own
    .split(/[\s.,]+/u)
    // Anything with a digit may be a phone or record number typed into the name.
    .filter((word) => /\p{L}/u.test(word) && !/\p{N}/u.test(word))
    .filter((word) => !TITLES.has(word.toLowerCase()));
  // A single letter is an initial: "K. Ramesh" is Ramesh.
  const first = words.findIndex((word) => letters(word).length > 1);
  if (first === -1) return null;
  const other = words.filter((_, index) => index !== first).at(-1);
  const initial = other && letters(other)[0];
  return initial ? `${words[first] ?? ''} ${initial.toUpperCase()}.` : (words[first] ?? null);
}
