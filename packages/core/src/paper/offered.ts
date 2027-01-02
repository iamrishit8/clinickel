/**
 * What the review screen fills in for one medicine of a draft, before the doctor touches it. The
 * accuracy scorecard scores this, so that it measures what a doctor is actually offered.
 */
import type {
  DraftMedicine,
  Medicine,
  MedicineMatching,
  PrescriptionLine,
} from '@clinickel/contracts';
import { readDuration, readFrequency } from '../prescribing/line.ts';
import { durationTyped } from './learning.ts';

export type OfferedChoice = Pick<Medicine, 'brand' | 'salts'> & { form: Medicine['form'] | null };

export interface OfferedOption extends OfferedChoice {
  value: string;
}

export interface OfferedMedicine {
  /** The chosen option's value, or empty. */
  chosen: string;
  options: OfferedOption[];
  dose: string;
  frequency: string;
  duration: string;
  instructions: string;
}

export function offerMedicine(
  medicine: DraftMedicine,
  matching: MedicineMatching | undefined,
  /** What `applyLearnt` offers, by field. */
  learnt: Record<string, string>,
  index: number,
): OfferedMedicine {
  const { suggested, others = [] } = matching ?? {};
  const options: OfferedOption[] = [...(suggested ? [suggested] : []), ...others].map(
    ({ medicine: { id, brand, salts, form } }) => ({ value: id, brand, salts, form }),
  );
  const written = [medicine.name.text, medicine.strength?.text].filter(Boolean).join(' ');
  if (medicine.name.text) {
    options.push({ value: 'written', brand: written, salts: [], form: null });
  }
  const at = `medicines.${String(index)}`;
  return {
    chosen: suggested?.medicine.id ?? '',
    options,
    dose: medicine.dose?.text ?? '',
    frequency: learnt[`${at}.frequency`] ?? medicine.frequency?.text ?? '',
    duration: learnt[`${at}.duration`] ?? durationTyped(medicine.duration?.text ?? ''),
    instructions: learnt[`${at}.instructions`] ?? medicine.instructions?.text ?? '',
  };
}

/** The prescription line that what is filled in would add. */
export function offeredLine(id: string, item: OfferedMedicine): PrescriptionLine {
  const chosen = item.options.find((option) => option.value === item.chosen);
  return {
    id,
    brand: chosen?.brand ?? null,
    salts: chosen?.salts ?? [],
    form: chosen?.form ?? null,
    dose: item.dose.trim(),
    frequency: readFrequency(item.frequency)?.written ?? item.frequency.trim(),
    food: null,
    duration: readDuration(item.duration) ?? null,
    instructions: item.instructions.trim(),
  };
}
