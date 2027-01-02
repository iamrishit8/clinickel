import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Transcriber } from '@clinickel/adapters';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bakeOff, bakeTable } from './bakeoff.ts';

let folder: string;
const candidate = (model: string, transcribe: Transcriber['transcribe']): Transcriber => ({
  model,
  demonstration: false,
  transcribe,
});

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'bake-'));
  await writeFile(join(folder, 'one.wav'), 'sound');
  await writeFile(
    join(folder, 'samples.json'),
    JSON.stringify([{ file: 'one.wav', said: 'Crocin 500 दिन में दो बार', terms: ['Crocin'] }]),
  );
});
afterAll(() => rm(folder, { recursive: true, force: true }));

describe('the speech bake-off', () => {
  it('scores each service on the same recordings, failures apart', async () => {
    const results = await bakeOff(folder, [
      candidate('good', () => Promise.resolve('Crocin 500 दिन में दो बार')),
      candidate('poor', () => Promise.resolve('Krosin 50 दिन में दो बार')),
      candidate('down', () => Promise.reject(new Error('no'))),
    ]);
    expect(bakeTable(results).split('\n').slice(2)).toEqual([
      '| good | 1 | 0 | 0.0% | 0 of 1 | 0 |',
      '| poor | 1 | 0 | 33.3% | 1 of 1 | 1 |',
      '| down | 1 | 1 | - | 0 of 0 | 0 |',
    ]);
  });
});
