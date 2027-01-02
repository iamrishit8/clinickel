/**
 * How well a speech service wrote out a recording, against what was actually said. Used to choose a
 * provider: word errors overall, and above all the medicine names and numbers that came out wrong.
 */

const DEVANAGARI_ZERO = '०'.charCodeAt(0);

export function spokenWords(text: string): string[] {
  return (
    text
      .normalize('NFD')
      // The dot below (nukta) and the two nasal marks are written either way.
      .replace(/\u093c/g, '')
      .replace(/\u0901/g, '\u0902')
      .normalize('NFC')
      .replace(/[०-९]/g, (digit) => String(digit.charCodeAt(0) - DEVANAGARI_ZERO))
      .toLowerCase()
      // A point between digits is part of a number; all other punctuation only separates.
      .replace(/(?<!\d)\.|\.(?!\d)/g, ' ')
      .split(/[^\p{L}\p{M}\p{N}.]+/u)
      .filter(Boolean)
  );
}

/** Fewest words to add, drop or change to turn one into the other. */
function distance(a: string[], b: string[]): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  a.forEach((word, i) => {
    const next = [i + 1];
    b.forEach((other, j) => {
      next.push(
        Math.min(
          (row[j] ?? 0) + (word === other ? 0 : 1),
          (row[j + 1] ?? 0) + 1,
          (next[j] ?? 0) + 1,
        ),
      );
    });
    row = next;
  });
  return row[b.length] ?? 0;
}

export interface ClipScore {
  words: number;
  wordErrors: number;
  terms: number;
  /** Terms that are not in what was written out. */
  missedTerms: string[];
  /** Numbers written out that were never said. A wrong dose shows up here. */
  inventedNumbers: string[];
}

const numbers = (list: string[]) => list.filter((word) => /\d/.test(word));

/** `terms` are the words that matter most, such as medicine names and doses. */
export function scoreClip(said: string, heard: string, terms: readonly string[]): ClipScore {
  const reference = spokenWords(said);
  const answer = spokenWords(heard);
  const joined = ` ${answer.join(' ')} `;
  const left = numbers(reference);
  return {
    words: reference.length,
    wordErrors: distance(reference, answer),
    terms: terms.length,
    missedTerms: terms.filter((term) => !joined.includes(` ${spokenWords(term).join(' ')} `)),
    inventedNumbers: numbers(answer).filter((number) => {
      const at = left.indexOf(number);
      if (at >= 0) left.splice(at, 1);
      return at < 0;
    }),
  };
}
