/**
 * Runs a test set through what the app does with a reader's answer, and scores what the doctor
 * would be offered. The reader is the set's recorded answers, or a real one.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ReaderError, type PageReader, type SpokenReader } from '@clinickel/adapters';
import type { Medicine, PaperDraft } from '@clinickel/contracts';
import {
  addToScore,
  createNameIndex,
  emptyScore,
  learnFrom,
  matchMedicine,
  medicineKey,
  offeredMedicines,
  tidyReading,
  tidySpoken,
  type Learnt,
  type Score,
  type TrueMedicine,
} from '@clinickel/core';
import {
  catalogueEntry,
  chosenLine,
  trueMedicines,
  uncheckedReading,
  uncheckedSpoken,
  type DictationSet,
  type PaperSet,
  type photoSet,
} from './sets.ts';
import type { z } from 'zod';

export interface Run {
  score: Score;
  /** Pages or dictations, and those a real reader did not answer, which are in no figure. */
  cases: number;
  failed: number;
}

/** Any size will do for recorded answers, whose boxes are not scored. */
const RECORDED_PAGE = { width: 600, height: 800 };

type Doctor = Pick<PaperSet, 'prescribed' | 'past'>;

function doctorOf(catalogue: Map<string, Medicine>, { prescribed, past }: Doctor) {
  const index = createNameIndex([...catalogue.values()]);
  const habits = new Map(
    Object.entries(prescribed).map(([id, times]) => [
      medicineKey(catalogueEntry(catalogue, id)),
      times,
    ]),
  );
  const learnt = learnFrom(
    past.map(({ read, chose }) => ({
      draft: tidyReading(uncheckedReading([read], false), RECORDED_PAGE),
      review: {
        note: { complaints: [], examination: [], diagnosis: [], plan: [] },
        medicines: [chosenLine(catalogueEntry(catalogue, chose.medicine), chose)],
      },
      adult: true,
    })),
  );
  const matcher = (adult: boolean, learning: Learnt | undefined) => (draft: PaperDraft) =>
    draft.medicines.map((line) =>
      matchMedicine(line, {
        catalogues: [index],
        prescribed: habits,
        adult,
        ...(learning && { learnt: learning.medicines }),
      }),
    );
  return { learnt, matcher };
}

interface Case {
  adult: boolean;
  truth: TrueMedicine[];
  /** Null where the reader did not answer. */
  draft: () => Promise<PaperDraft | null>;
}

async function scoreCases(
  cases: Case[],
  { matcher }: ReturnType<typeof doctorOf>,
  learning: Learnt | undefined,
  /** Paper's fields are also filled from earlier corrections; dictation's are not. */
  filled: Learnt | undefined,
): Promise<Run> {
  let score = emptyScore();
  let failed = 0;
  // One at a time: a real reader has limits on how fast it is asked.
  for (const one of cases) {
    const draft = await one.draft();
    if (!draft) {
      failed += 1;
      continue;
    }
    const offered = offeredMedicines(draft, matcher(one.adult, learning), filled);
    score = addToScore(score, offered, one.truth, draft.missed);
  }
  return { score, cases: cases.length, failed };
}

const answered = async <Answer>(ask: Promise<Answer>) => {
  try {
    return await ask;
  } catch (error) {
    if (error instanceof ReaderError) return null;
    throw error;
  }
};

export function runPaper(
  catalogue: Map<string, Medicine>,
  set: PaperSet,
  { learning }: { learning: boolean },
) {
  const doctor = doctorOf(catalogue, set);
  const learnt = learning ? doctor.learnt : undefined;
  const cases = set.pages.map((page) => ({
    adult: page.adult,
    truth: trueMedicines(catalogue, page.truth),
    draft: () =>
      Promise.resolve(tidyReading(uncheckedReading(page.read, page.missed), RECORDED_PAGE)),
  }));
  return scoreCases(cases, doctor, learnt, learnt);
}

/** With `reader`, it is asked about each transcript in place of the recorded answer. */
export function runDictation(
  catalogue: Map<string, Medicine>,
  set: DictationSet,
  reader?: SpokenReader,
) {
  const doctor = doctorOf(catalogue, set);
  const cases = set.dictations.map((one) => ({
    adult: one.adult,
    truth: trueMedicines(catalogue, one.truth),
    draft: async () => {
      const raw = reader
        ? await answered(reader.read(one.transcript))
        : uncheckedSpoken(one.read, one.missed);
      return raw && tidySpoken(raw, one.transcript).draft;
    },
  }));
  return scoreCases(cases, doctor, doctor.learnt, undefined);
}

/** Width and height from a JPEG's frame header. */
export function jpegSize(bytes: Uint8Array) {
  const at = (index: number) => bytes[index] ?? 0;
  let index = 2;
  while (at(0) === 0xff && at(1) === 0xd8 && index + 9 < bytes.length && at(index) === 0xff) {
    const marker = at(index + 1);
    // Start of frame, which is not the Huffman, arithmetic or reserved table among them.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return {
        height: at(index + 5) * 256 + at(index + 6),
        width: at(index + 7) * 256 + at(index + 8),
      };
    }
    index += 2 + at(index + 2) * 256 + at(index + 3);
  }
  throw new Error('Not a JPEG whose size can be read');
}

/** Real photos, read by a real reader, with no doctor's habits to lean on. */
export function runPhotos(
  catalogue: Map<string, Medicine>,
  folder: string,
  set: z.infer<typeof photoSet>,
  reader: PageReader,
) {
  const doctor = doctorOf(catalogue, { prescribed: {}, past: [] });
  const cases = set.map((page) => ({
    adult: page.adult,
    truth: trueMedicines(catalogue, page.truth),
    draft: async () => {
      const bytes = await readFile(join(folder, page.file));
      const size = jpegSize(bytes);
      const raw = await answered(reader.read({ image: bytes.toString('base64'), ...size }));
      return raw && tidyReading(raw, size);
    },
  }));
  return scoreCases(cases, doctor, undefined, undefined);
}
