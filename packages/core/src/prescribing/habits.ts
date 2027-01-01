/**
 * What a doctor writes again and again: the usual way each medicine is taken, and laying a template
 * or an earlier prescription over the one being written.
 */
import {
  MAX_ADVICE,
  MAX_LINES,
  type Prescription,
  type PrescriptionLine,
  type Taking,
  type UsualMedicine,
} from '@clinickel/contracts';
import { medicineKey } from './medicine.ts';

/** Below this age nothing is filled in: doses go by weight and age, not by habit. */
export const USUAL_DOSE_AGE = 18;
export const MAX_USUAL_MEDICINES = 200;

export interface PastPrescription {
  items: readonly PrescriptionLine[];
  /** The patient was an adult of known age. Only these teach a usual dose. */
  adult: boolean;
}

const takingOf = ({ dose, frequency, food, duration, instructions }: PrescriptionLine): Taking => ({
  dose,
  frequency,
  food,
  duration:
    duration && duration !== 'continue' ? { count: duration.count, unit: duration.unit } : duration,
  instructions,
});

/** `past` is latest first, which settles which of two equally common ways is the usual one. */
export function usualMedicines(past: readonly PastPrescription[]): UsualMedicine[] {
  const found = new Map<
    string,
    { line: PrescriptionLine; times: number; ways: Map<string, { taking: Taking; count: number }> }
  >();
  for (const { items, adult } of past) {
    const here = new Set<string>();
    for (const line of items) {
      const key = medicineKey(line);
      const medicine = found.get(key) ?? { line, times: 0, ways: new Map() };
      found.set(key, medicine);
      if (!here.has(key)) medicine.times += 1;
      here.add(key);
      if (!adult) continue;
      const taking = takingOf(line);
      const way = JSON.stringify(taking);
      const known = medicine.ways.get(way);
      if (known) known.count += 1;
      else medicine.ways.set(way, { taking, count: 1 });
    }
  }
  // Both sorts keep the order of first sight, the latest, among equals.
  return [...found.values()]
    .sort((a, b) => b.times - a.times)
    .slice(0, MAX_USUAL_MEDICINES)
    .map(({ line: { brand, salts, form }, times, ways }) => ({
      brand,
      salts,
      form,
      times,
      usual: [...ways.values()].sort((a, b) => b.count - a.count)[0]?.taking ?? null,
    }));
}

export interface Added {
  prescription: Prescription;
  /** Lines put on. */
  added: number;
  /** Medicines that were on it already, and stay as they were. */
  alreadyThere: number;
  /** Lines with no room for them. */
  noRoom: number;
  adviceNoRoom: boolean;
}

/** Lays `source` over `current`. Nothing already written is changed or taken off. */
export function addToPrescription(
  current: Prescription,
  source: Prescription,
  newId: () => string,
): Added {
  const items = [...current.items];
  const there = new Set(items.map(medicineKey));
  let alreadyThere = 0;
  let noRoom = 0;
  for (const line of source.items) {
    const key = medicineKey(line);
    if (there.has(key)) alreadyThere += 1;
    else if (items.length >= MAX_LINES) noRoom += 1;
    else {
      items.push({ ...line, id: newId() });
      there.add(key);
    }
  }
  const more = source.advice.trim();
  let { advice } = current;
  let adviceNoRoom = false;
  if (more && !advice.includes(more)) {
    const joined = advice.trim() ? `${advice.trimEnd()}\n${more}` : more;
    if (joined.length <= MAX_ADVICE) advice = joined;
    else adviceNoRoom = true;
  }
  return {
    // Reasons stay with this prescription's own lines; none come across with copied ones.
    prescription: { ...current, items, advice },
    added: items.length - current.items.length,
    alreadyThere,
    noRoom,
    adviceNoRoom,
  };
}
