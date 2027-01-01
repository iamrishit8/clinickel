/**
 * Rules of a prescription line: how what a doctor types for "when" and "how long" is read, what a
 * line must say before it can be added, and when two prescriptions are the same.
 */
import type {
  DurationUnit,
  MedicineForm,
  Prescription,
  PrescriptionLine,
} from '@clinickel/contracts';
import { describeSalts } from './medicine.ts';

export type { PrescriptionLine };

export type FrequencyCode =
  'od' | 'bd' | 'tds' | 'qid' | 'hs' | 'sos' | 'stat' | 'weekly' | 'alternate';

export type Frequency =
  /** Amounts in the morning, at noon and at night, with a fourth for a four-times pattern. */
  | { kind: 'slots'; counts: string[] }
  | { kind: 'code'; code: FrequencyCode }
  | { kind: 'words'; text: string };

const CODES: Record<FrequencyCode, { written: string; typed: string[] }> = {
  od: { written: 'OD', typed: ['od', 'once daily'] },
  bd: { written: 'BD', typed: ['bd', 'bid', 'bds', 'twice daily'] },
  tds: { written: 'TDS', typed: ['tds', 'tid', 'thrice daily'] },
  qid: { written: 'QID', typed: ['qid', 'qds'] },
  hs: { written: 'HS', typed: ['hs', 'at bedtime'] },
  sos: { written: 'SOS', typed: ['sos', 'prn', 'when needed'] },
  stat: { written: 'STAT', typed: ['stat', 'now'] },
  weekly: { written: 'Weekly', typed: ['weekly', 'once a week'] },
  alternate: { written: 'Alternate days', typed: ['alternate days', 'alt days', 'eod'] },
};

const FRACTIONS: Record<string, string> = { '1/2': '½', '0.5': '½', '1/4': '¼', '0.25': '¼' };
const AMOUNT = /^(\d{1,2}|\d?[½¼]|\d\.5)$/;

function slotsOf(text: string) {
  const parts = /^[0-4]{3,4}$/.test(text) ? [...text] : text.split(/[\s+–-]+/);
  if (parts.length !== 3 && parts.length !== 4) return null;
  const counts = parts.map((part) => FRACTIONS[part] ?? part.replace(/^(\d)1\/2$/, '$1½'));
  if (!counts.every((count) => AMOUNT.test(count))) return null;
  return counts.every((count) => count === '0') ? null : counts;
}

/**
 * What was typed for "when", as it is written on the prescription and as what it means. Null for
 * nothing, and for figures that are not a pattern, which are never guessed at.
 */
export function readFrequency(typed: string): { written: string; meaning: Frequency } | null {
  const text = typed.trim().replace(/\s+/g, ' ');
  if (!text) return null;
  const plain = text.toLowerCase().replace(/\./g, '');
  const code = (Object.keys(CODES) as FrequencyCode[]).find((one) =>
    CODES[one].typed.includes(plain),
  );
  if (code) return { written: CODES[code].written, meaning: { kind: 'code', code } };
  if (/^[\d½¼/.+\s–-]+$/.test(text)) {
    const counts = slotsOf(text);
    return counts && { written: counts.join('-'), meaning: { kind: 'slots', counts } };
  }
  return { written: text, meaning: { kind: 'words', text } };
}

const UNITS: [DurationUnit, RegExp, number][] = [
  ['days', /^(\d+) ?(d|day|days)?$/, 365],
  ['weeks', /^(\d+) ?(w|wk|wks|week|weeks)$/, 52],
  ['months', /^(\d+) ?(m|mo|month|months)$/, 12],
];

/** What was typed for "how long": a bare figure is days. `undefined` where it is not understood. */
export function readDuration(typed: string): PrescriptionLine['duration'] | undefined {
  const text = typed.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!text) return null;
  if (['c', 'cont', 'continue', 'ongoing'].includes(text)) return 'continue';
  for (const [unit, pattern, most] of UNITS) {
    const count = Number(pattern.exec(text)?.[1]);
    if (count >= 1 && count <= most) return { count, unit };
  }
  return undefined;
}

export type LineProblem =
  'medicine_needed' | 'when_needed' | 'when_unclear' | 'dose_needed' | 'dose_unit' | 'dose_twice';

/** Forms measured out, where a bare figure could be a spoon, a millilitre or a unit. */
const MEASURED = new Set<MedicineForm>(['syrup', 'suspension', 'solution', 'drops', 'injection']);
/** Forms put on the skin, where "how much" often goes unsaid. */
const APPLIED = new Set<MedicineForm>(['cream', 'ointment', 'gel', 'lotion']);

type Checked = Pick<PrescriptionLine, 'brand' | 'salts' | 'form' | 'dose' | 'frequency'>;

/** Why a line cannot be on a prescription as it stands. */
export function lineProblems(line: Checked): LineProblem[] {
  const problems: LineProblem[] = [];
  if (!line.brand && line.salts.length === 0) problems.push('medicine_needed');
  const when = readFrequency(line.frequency);
  if (!when) problems.push(line.frequency.trim() ? 'when_unclear' : 'when_needed');
  const dose = line.dose.trim();
  const counts = when?.meaning.kind === 'slots' ? when.meaning.counts : undefined;
  const measured = line.form !== null && MEASURED.has(line.form);
  if (!dose) {
    const saidByPattern = counts !== undefined && !measured;
    if (!saidByPattern && !(line.form && APPLIED.has(line.form))) problems.push('dose_needed');
    return problems;
  }
  // A typed name may be a syrup.
  if ((measured || line.form === null) && /^[\d½¼/. -]+$/.test(dose)) problems.push('dose_unit');
  // "2-0-2" already says how much, and a dose beside it could be read as a multiple of it.
  if (counts?.some((count) => count !== '0' && count !== '1')) problems.push('dose_twice');
  return problems;
}

export const emptyPrescription = (): Prescription => ({ items: [], advice: '' });

/** Key order does not matter: a stored line comes back with its keys in another order. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, one: unknown) =>
    one && typeof one === 'object' && !Array.isArray(one)
      ? Object.fromEntries(Object.entries(one).sort(([a], [b]) => (a < b ? -1 : 1)))
      : one,
  );

/** No reasons and an empty list of them are the same prescription. */
const settled = ({ items, advice, overrides }: Prescription) =>
  canonical({ items, advice, overrides: overrides ?? [] });

export const samePrescription = (a: Prescription, b: Prescription) => settled(a) === settled(b);

/** One line in English, for the activity log. */
export function describeLine(line: PrescriptionLine) {
  const salts = describeSalts(line.salts);
  const { duration } = line;
  return [
    line.brand ? (salts ? `${line.brand} (${salts})` : line.brand) : salts,
    line.dose,
    line.frequency,
    line.food?.replace('_', ' '),
    duration === 'continue' ? 'continue' : duration && `${String(duration.count)} ${duration.unit}`,
    line.instructions,
  ]
    .filter(Boolean)
    .join(' · ');
}
