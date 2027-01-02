/** The scorecard's files, and the run that needs no key. */
import { readFile, writeFile, appendFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { todayInIndia } from '@clinickel/core';
import {
  isNews,
  parseHistory,
  renderReport,
  setVersion,
  type Entry,
  type Suite,
} from './report.ts';
import { runDictation, runPaper, type Run } from './run.ts';
import { demoCatalogue, dictationSet, loadSet, paperSet } from './sets.ts';

const inDocs = (name: string) =>
  fileURLToPath(new URL(`../../../../docs/${name}`, import.meta.url));

export const FILES = {
  paper: inDocs('accuracy/paper.json'),
  dictation: inDocs('accuracy/dictation.json'),
  history: inDocs('accuracy/history.jsonl'),
  report: inDocs('ACCURACY.md'),
};

export const entryOf = (suite: Suite, reader: string, set: string, run: Run): Entry => ({
  date: todayInIndia(new Date()),
  suite,
  reader,
  set: setVersion(set),
  ...run,
});

export async function recordedEntries(): Promise<Entry[]> {
  const catalogue = await demoCatalogue();
  const paper = await loadSet(FILES.paper, paperSet);
  const dictation = await loadSet(FILES.dictation, dictationSet);
  return [
    entryOf(
      'paper',
      'recorded',
      paper.text,
      await runPaper(catalogue, paper.set, { learning: true }),
    ),
    entryOf(
      'paper-without-learning',
      'recorded',
      paper.text,
      await runPaper(catalogue, paper.set, { learning: false }),
    ),
    entryOf('dictation', 'recorded', dictation.text, await runDictation(catalogue, dictation.set)),
  ];
}

export const readHistory = async () =>
  parseHistory(await readFile(FILES.history, 'utf8').catch(() => ''));

/** Adds what is given to the history and writes the page again. */
export async function record(entries: readonly Entry[]) {
  for (const entry of entries) await appendFile(FILES.history, `${JSON.stringify(entry)}\n`);
  await writeFile(FILES.report, renderReport(await readHistory()));
}

export async function recordNews() {
  const history = await readHistory();
  const news = (await recordedEntries()).filter((entry) => isNews(history, entry));
  await record(news);
  return news.length;
}
