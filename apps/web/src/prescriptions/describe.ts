/** A prescription line put in the reader's words. */
import type { PrescriptionLine } from '@clinickel/contracts';
import { describeSalts, readFrequency } from '@clinickel/core';
import type { Messages } from '@clinickel/i18n';

export const medicineName = ({ brand, salts }: Pick<PrescriptionLine, 'brand' | 'salts'>) =>
  brand ?? describeSalts(salts);

/** What "when" means, to be read back beside what was typed. */
export function whenInWords(t: Messages, frequency: string) {
  const words = t.prescriptions;
  const read = readFrequency(frequency);
  if (!read) return undefined;
  const { meaning } = read;
  if (meaning.kind === 'code') return words.codes[meaning.code];
  if (meaning.kind === 'words') return meaning.text;
  const times = meaning.counts.length === 3 ? words.threeTimes : words.fourTimes;
  return meaning.counts
    .map((count, index) => (count === '0' ? '' : `${times[index] ?? ''} ${count}`))
    .filter(Boolean)
    .join(', ');
}

export function durationInWords(t: Messages, duration: PrescriptionLine['duration']) {
  const words = t.prescriptions;
  if (duration === null) return undefined;
  if (duration === 'continue') return words.continue;
  return words.units[duration.unit](duration.count);
}

/** As it is typed: the inverse of `readDuration`. */
export function durationTyped(duration: PrescriptionLine['duration']) {
  if (duration === null) return '';
  if (duration === 'continue') return 'continue';
  return `${String(duration.count)} ${duration.unit}`;
}

/** Dose, when, with food and how long: `1 tablet · 1-0-1 (Morning 1, night 1) · …`. */
export function takingInWords(t: Messages, line: PrescriptionLine) {
  const meaning = whenInWords(t, line.frequency);
  return [
    line.dose,
    meaning && meaning !== line.frequency ? `${line.frequency} (${meaning})` : line.frequency,
    line.food && t.prescriptions.food[line.food],
    durationInWords(t, line.duration) ?? t.prescriptions.noDuration,
    line.instructions,
  ]
    .filter(Boolean)
    .join(' · ');
}
