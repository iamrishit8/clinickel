/**
 * What is accepted from a page reader. Whatever it answered, writing it could not read stays
 * blank, and a doubtful answer is never passed off as a sure one.
 */
import type { DraftField, DraftMedicine, PageRegion, PaperDraft } from '@clinickel/contracts';

/** As an adapter hands it over: positions in pixels, and `absent` for what is not there. */
export interface UncheckedField {
  text: string;
  certainty: DraftField['confidence'] | 'absent';
  left: number;
  top: number;
  right: number;
  bottom: number;
}

type Part = keyof DraftMedicine;

export interface UncheckedReading {
  date: UncheckedField;
  complaints: UncheckedField[];
  examination: UncheckedField[];
  diagnosis: UncheckedField[];
  plan: UncheckedField[];
  vitals: UncheckedField[];
  medicines: Record<Part, UncheckedField>[];
  followUp: UncheckedField;
  missed: boolean;
}

export const MAX_READ_TEXT = 300;
export const MAX_READ_ITEMS = 40;

const within = (value: number, size: number) => Math.min(1, Math.max(0, value / size));

interface Size {
  width: number;
  height: number;
}

function regionOf(field: UncheckedField, { width, height }: Size): PageRegion | null {
  const region = {
    left: within(field.left, width),
    top: within(field.top, height),
    right: within(field.right, width),
    bottom: within(field.bottom, height),
  };
  return region.right > region.left && region.bottom > region.top ? region : null;
}

function fieldOf(field: UncheckedField, size: Size): DraftField | null {
  if (field.certainty === 'absent') return null;
  const region = regionOf(field, size);
  const whole = field.text.replace(/\s+/g, ' ').trim();
  if (field.certainty === 'unreadable') return { text: '', confidence: 'unreadable', region };
  if (!whole) return null;
  const text = whole.slice(0, MAX_READ_TEXT);
  // A question mark or a cut is doubt, however sure the reader said it was.
  const doubtful = text !== whole || text.includes('?');
  return { text, confidence: doubtful ? 'low' : field.certainty, region };
}

function medicineOf(line: Record<Part, UncheckedField>, size: Size): DraftMedicine | null {
  const name = fieldOf(line.name, size);
  const rest = {
    strength: fieldOf(line.strength, size),
    form: fieldOf(line.form, size),
    dose: fieldOf(line.dose, size),
    frequency: fieldOf(line.frequency, size),
    duration: fieldOf(line.duration, size),
    instructions: fieldOf(line.instructions, size),
  };
  if (!name && Object.values(rest).every((part) => !part)) return null;
  // Part of a name is a guess at a medicine.
  const read = name && name.confidence !== 'unreadable' && !name.text.includes('?');
  const blank: DraftField = { text: '', confidence: 'unreadable', region: name?.region ?? null };
  return { name: read ? name : blank, ...rest };
}

export function tidyReading(reading: UncheckedReading, size: Size): PaperDraft {
  let dropped = false;
  const first = <T>(items: T[]) => {
    dropped ||= items.length > MAX_READ_ITEMS;
    return items.slice(0, MAX_READ_ITEMS);
  };
  const list = (items: UncheckedField[]) =>
    first(items.flatMap((item) => fieldOf(item, size) ?? []));
  const draft = {
    date: fieldOf(reading.date, size),
    complaints: list(reading.complaints),
    examination: list(reading.examination),
    diagnosis: list(reading.diagnosis),
    plan: list(reading.plan),
    vitals: list(reading.vitals),
    medicines: first(reading.medicines.flatMap((line) => medicineOf(line, size) ?? [])),
    followUp: fieldOf(reading.followUp, size),
  };
  return { ...draft, missed: reading.missed || dropped };
}
