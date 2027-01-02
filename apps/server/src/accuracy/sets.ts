/**
 * The test sets of the accuracy scorecard. Each page or dictation says what is really there, and,
 * for the recorded run, what a reader answered, with its mistakes written in on purpose.
 */
import { readFile } from 'node:fs/promises';
import { createDemoDrugCatalogue } from '@clinickel/adapters';
import type { Medicine, PrescriptionLine } from '@clinickel/contracts';
import {
  medicineKey,
  readDuration,
  type UncheckedReading,
  type UncheckedSpoken,
} from '@clinickel/core';
import { z } from 'zod';

const PARTS = [
  'name',
  'strength',
  'form',
  'dose',
  'frequency',
  'duration',
  'instructions',
] as const;

const certainty = z.enum(['high', 'medium', 'low', 'unreadable']);

/** `"x 5 days"` is sure; `["Cetzen", "low"]` is not. A part left out is not there. */
const readField = z.union([z.string(), z.tuple([z.string(), certainty])]);
const readLine = z.partialRecord(z.enum(PARTS), readField);

/** `"Tab"` is said so; `["1-0-1", "morning and night"]` is worked out from those words. */
const spokenField = z.union([
  z.string(),
  z.tuple([z.string(), z.string()]),
  z.tuple([z.string(), z.string(), certainty]),
]);
const spokenLine = z.partialRecord(z.enum(PARTS), spokenField);

const truth = z.strictObject({
  name: z.string(),
  /** Its id in the demonstration catalogue, or null where the catalogue does not have it. */
  medicine: z.string().nullable(),
  strength: z.string().default(''),
  dose: z.string().default(''),
  frequency: z.string().default(''),
  duration: z.string().default(''),
  instructions: z.string().default(''),
});
export type SetTruth = z.infer<typeof truth>;

const doctor = {
  /** What the doctor has prescribed before: catalogue id to how often. */
  prescribed: z.record(z.string(), z.number()).default({}),
  /** Lines of earlier pages as read, and what the doctor made of each. */
  past: z
    .array(
      z.strictObject({
        read: readLine,
        chose: z.strictObject({
          medicine: z.string(),
          dose: z.string().default(''),
          frequency: z.string().default(''),
          duration: z.string().default(''),
          instructions: z.string().default(''),
        }),
      }),
    )
    .default([]),
};

const about = { id: z.string(), about: z.string(), adult: z.boolean().default(true) };

export const paperSet = z.strictObject({
  ...doctor,
  pages: z
    .array(
      z.strictObject({
        ...about,
        truth: z.array(truth),
        read: z.array(readLine),
        /** The reader said something on the page is in none of its fields. */
        missed: z.boolean().default(false),
      }),
    )
    .min(1),
});
export type PaperSet = z.infer<typeof paperSet>;

export const dictationSet = z.strictObject({
  ...doctor,
  dictations: z
    .array(
      z.strictObject({
        ...about,
        /** As the speech service wrote it, which may not be what was said. */
        transcript: z.string(),
        truth: z.array(truth),
        read: z.array(spokenLine),
        missed: z.boolean().default(false),
      }),
    )
    .min(1),
});
export type DictationSet = z.infer<typeof dictationSet>;

/** Real photos with what is on them, kept outside the repository (docs/TESTING.md). */
export const photoSet = z
  .array(
    z.strictObject({ file: z.string(), adult: z.boolean().default(true), truth: z.array(truth) }),
  )
  .min(1);

export async function loadSet<Set>(path: string, schema: z.ZodType<Set>) {
  const text = await readFile(path, 'utf8');
  return { set: schema.parse(JSON.parse(text)), text };
}

export async function demoCatalogue(): Promise<Map<string, Medicine>> {
  const entries = await createDemoDrugCatalogue().medicines();
  return new Map(entries.map((entry) => [entry.id, { ...entry, source: 'reference' }]));
}

export function catalogueEntry(catalogue: Map<string, Medicine>, id: string): Medicine {
  const medicine = catalogue.get(id);
  if (!medicine) throw new Error(`The test set names a medicine the catalogue lacks: ${id}`);
  return medicine;
}

export const trueMedicines = (catalogue: Map<string, Medicine>, lines: readonly SetTruth[]) =>
  lines.map((line) => ({
    ...line,
    medicine: line.medicine === null ? '' : medicineKey(catalogueEntry(catalogue, line.medicine)),
  }));

export function chosenLine(
  medicine: Medicine,
  chose: PaperSet['past'][number]['chose'],
): PrescriptionLine {
  return {
    id: medicine.id,
    brand: medicine.brand,
    salts: medicine.salts,
    form: medicine.form,
    dose: chose.dose,
    frequency: chose.frequency,
    food: null,
    duration: readDuration(chose.duration) ?? null,
    instructions: chose.instructions,
  };
}

const NO_BOX = { left: 10, top: 10, right: 20, bottom: 20 };

function uncheckedField(field: z.infer<typeof readField> | undefined) {
  if (field === undefined) return { text: '', certainty: 'absent' as const, ...NO_BOX };
  const [text, sure] = typeof field === 'string' ? [field, 'high' as const] : field;
  return { text, certainty: sure, ...NO_BOX };
}

export const uncheckedLine = (line: z.infer<typeof readLine>) =>
  Object.fromEntries(
    PARTS.map((part) => [part, uncheckedField(line[part])]),
  ) as UncheckedReading['medicines'][number];

export function uncheckedReading(lines: z.infer<typeof readLine>[], missed: boolean) {
  const none = uncheckedField(undefined);
  return {
    date: none,
    complaints: [],
    examination: [],
    diagnosis: [],
    plan: [],
    vitals: [],
    medicines: lines.map(uncheckedLine),
    followUp: none,
    missed,
  } satisfies UncheckedReading;
}

function uncheckedHeard(field: z.infer<typeof spokenField> | undefined) {
  if (field === undefined) return { text: '', heard: '', certainty: 'absent' as const };
  const [text, heard, sure = 'high' as const] = typeof field === 'string' ? [field, field] : field;
  return { text, heard, certainty: sure };
}

export const uncheckedSpoken = (
  lines: z.infer<typeof spokenLine>[],
  missed: boolean,
): UncheckedSpoken => ({
  medicines: lines.map(
    (line) =>
      Object.fromEntries(
        PARTS.map((part) => [part, uncheckedHeard(line[part])]),
      ) as UncheckedSpoken['medicines'][number],
  ),
  missed,
});
