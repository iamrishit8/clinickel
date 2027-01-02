import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemoPageReader, ReaderError, type SpokenReader } from '@clinickel/adapters';
import { SCORED_PARTS } from '@clinickel/core';
import { describe, expect, it } from 'vitest';
import { FILES, readHistory, recordedEntries } from './card.ts';
import { isNews, renderReport } from './report.ts';
import { jpegSize, runDictation, runPhotos } from './run.ts';
import { demoCatalogue, dictationSet, loadSet, photoSet } from './sets.ts';

const STALE = 'Run `node apps/server/src/accuracy/scorecard.ts` and commit what it writes';

describe('the accuracy scorecard', () => {
  it('lets nothing wrong be added without a tick (the phase 6 exit)', async () => {
    const entries = await recordedEntries();
    for (const { suite, score } of entries) {
      for (const part of SCORED_PARTS) {
        expect(score.parts[part].wrongUnticked, `${suite} ${part}`).toBe(0);
      }
    }
    // The sets do hold mistakes, or the check above would say nothing.
    expect(entries.every(({ score }) => score.parts.medicine.wrong > 0)).toBe(true);
  });

  it('has its history and published page up to date', async () => {
    const history = await readHistory();
    const news = (await recordedEntries()).filter((entry) => isNews(history, entry));
    expect(news, STALE).toEqual([]);
    expect(await readFile(FILES.report, 'utf8'), STALE).toBe(renderReport(history));
  });

  it('asks a real reader about the transcripts, and leaves out what it did not answer', async () => {
    const { set } = await loadSet(FILES.dictation, dictationSet);
    const reader: SpokenReader = {
      model: 'stand-in',
      demonstration: false,
      read: () => Promise.reject(new ReaderError('unreachable')),
    };
    const run = await runDictation(await demoCatalogue(), set, reader);
    expect(run.failed).toBe(set.dictations.length);
    expect(run.score.medicines).toBe(0);
  });

  it('reads photos from a folder', async () => {
    // A JPEG's start, an unrelated segment and its frame header: 800 high, 600 wide.
    const jpeg = Uint8Array.from([
      0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 3, 32, 2, 88, 1, 1, 17, 0,
    ]);
    expect(jpegSize(jpeg)).toEqual({ width: 600, height: 800 });
    expect(() => jpegSize(Uint8Array.from([0x89, 0x50]))).toThrow('JPEG');

    const folder = await mkdtemp(join(tmpdir(), 'clinickel-accuracy-'));
    try {
      await writeFile(join(folder, 'one.jpg'), jpeg);
      const pages = photoSet.parse([
        {
          file: 'one.jpg',
          truth: [{ name: 'Febrinil', medicine: 'demo:Febrinil:Paracetamol:tablet:650 mg' }],
        },
      ]);
      const run = await runPhotos(await demoCatalogue(), folder, pages, createDemoPageReader());
      expect(run).toMatchObject({ cases: 1, failed: 0, score: { medicines: 1, invented: 2 } });
      expect(run.score.parts.medicine.right).toBe(1);
    } finally {
      await rm(folder, { recursive: true });
    }
  });
});
