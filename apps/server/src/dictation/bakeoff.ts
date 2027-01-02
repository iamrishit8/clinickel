/**
 * The speech bake-off: the same recordings go to each service, and what comes back is scored
 * against what was said. Run it with `bake.ts` (docs/TESTING.md).
 */
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { AudioType, Transcriber } from '@clinickel/adapters';
import { scoreClip, type ClipScore } from '@clinickel/core';
import { z } from 'zod';

const TYPES: Record<string, AudioType> = {
  '.wav': 'audio/wav',
  '.webm': 'audio/webm',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.mp4': 'audio/mp4',
};

/** `samples.json`, beside the recordings. */
const samplesFile = z
  .array(
    z.strictObject({
      file: z.string(),
      /** Exactly what was said: Hindi in Devanagari, English in Latin letters. */
      said: z.string().min(1),
      /** Medicine names, doses and other words that must not be lost. */
      terms: z.array(z.string()),
    }),
  )
  .min(1);

export interface BakeResult {
  model: string;
  clips: number;
  /** Recordings the service did not write out. They are in none of the other figures. */
  failed: number;
  /** Word errors for each word said, from 0. Null where nothing was written out. */
  wordErrorRate: number | null;
  terms: number;
  missedTerms: number;
  inventedNumbers: number;
}

export async function bakeOff(folder: string, candidates: readonly Transcriber[]) {
  const samples = samplesFile.parse(
    JSON.parse(await readFile(join(folder, 'samples.json'), 'utf8')),
  );
  const clips = await Promise.all(
    samples.map(async (sample) => {
      const type = TYPES[extname(sample.file).toLowerCase()];
      if (!type) throw new Error(`Not a kind of recording that can be sent: ${sample.file}`);
      return { ...sample, type, audio: new Uint8Array(await readFile(join(folder, sample.file))) };
    }),
  );
  const results: BakeResult[] = [];
  for (const candidate of candidates) {
    const scores: ClipScore[] = [];
    for (const { audio, type, said, terms } of clips) {
      try {
        scores.push(scoreClip(said, await candidate.transcribe({ audio, type }), terms));
      } catch {
        // Counted below.
      }
    }
    const sum = (of: (score: ClipScore) => number) =>
      scores.reduce((total, score) => total + of(score), 0);
    const said = sum((score) => score.words);
    results.push({
      model: candidate.model,
      clips: clips.length,
      failed: clips.length - scores.length,
      wordErrorRate: said ? sum((score) => score.wordErrors) / said : null,
      terms: sum((score) => score.terms),
      missedTerms: sum((score) => score.missedTerms.length),
      inventedNumbers: sum((score) => score.inventedNumbers.length),
    });
  }
  return results;
}

export const bakeTable = (results: readonly BakeResult[]) =>
  [
    '| Service | Recordings | Failed | Word error rate | Key terms missed | Numbers never said |',
    '| --- | --- | --- | --- | --- | --- |',
    ...results.map((one) =>
      [
        '',
        one.model,
        one.clips,
        one.failed,
        one.wordErrorRate === null ? '-' : `${(one.wordErrorRate * 100).toFixed(1)}%`,
        `${String(one.missedTerms)} of ${String(one.terms)}`,
        one.inventedNumbers,
        '',
      ]
        .join(' | ')
        .trim(),
    ),
  ].join('\n');
