/**
 * The scorecard over time: one line of `history.jsonl` for each measurement, and the page in the
 * docs written from it.
 */
import { createHash } from 'node:crypto';
import { SCORED_PARTS, type Score } from '@clinickel/core';
import type { Run } from './run.ts';

export const SUITES = ['paper', 'paper-without-learning', 'dictation', 'photos'] as const;
export type Suite = (typeof SUITES)[number];

export interface Entry extends Run {
  date: string;
  suite: Suite;
  /** `recorded`, or the model that read. */
  reader: string;
  /** Which version of the test set, so that a change of score can be told from a change of set. */
  set: string;
}

export const setVersion = (text: string) =>
  createHash('sha256').update(text).digest('hex').slice(0, 12);

export const parseHistory = (text: string): Entry[] =>
  text
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Entry);

const kind = (entry: Pick<Entry, 'suite' | 'reader'>) => `${entry.suite} ${entry.reader}`;

export const latest = (history: readonly Entry[]) => [
  ...new Map(history.map((entry) => [kind(entry), entry])).values(),
];

const result = ({ set, score, cases, failed }: Entry) =>
  JSON.stringify([set, cases, failed, score]);

/** Whether a measurement says something the last of its kind did not. */
export function isNews(history: readonly Entry[], entry: Entry) {
  const last = latest(history).find((one) => kind(one) === kind(entry));
  return !last || result(last) !== result(entry);
}

const table = (head: string[], rows: (string | number)[][]) =>
  [head, head.map(() => '---'), ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n');

const total = (score: Score, key: 'wrong' | 'wrongUnmarked' | 'wrongUnticked') =>
  SCORED_PARTS.reduce((sum, part) => sum + score.parts[part][key], 0);

const TITLES: Record<Suite, string> = {
  paper: 'Paper, with what was learnt from the doctor',
  'paper-without-learning': 'Paper, with nothing learnt',
  dictation: 'Medicines from dictation',
  photos: 'Photos of real pages',
};

function section(entry: Entry) {
  const { score } = entry;
  const failed = entry.failed ? `, ${String(entry.failed)} unanswered` : '';
  return [
    `### ${TITLES[entry.suite]}: ${entry.reader}`,
    `${entry.date}, set \`${entry.set}\`: ${String(entry.cases)} cases${failed}, ` +
      `${String(score.medicines)} medicines. Missed altogether: ${String(score.omitted)} ` +
      `(${String(score.omittedSilently)} without saying so). Made up: ${String(score.invented)}.`,
    table(
      ['Part', 'Right', 'Left blank', 'Wrong', 'Wrong, shown as sure', 'Wrong, needing no tick'],
      SCORED_PARTS.map((part) => {
        const one = score.parts[part];
        return [part, one.right, one.blank, one.wrong, one.wrongUnmarked, one.wrongUnticked];
      }),
    ),
  ].join('\n\n');
}

const INTRODUCTION = `# Accuracy

Written by \`node apps/server/src/accuracy/scorecard.ts\`; do not edit by hand. How to run it and what the columns mean: TESTING "Accuracy scorecard".

**No reader has been measured on real handwriting or real speech.** Where the reader is \`recorded\`, its answers were written by hand, with mistakes put in on purpose. Those figures show what Clinickel does with a mistake: whether it puts it right, leaves a blank, casts doubt on it or lets it through. They say nothing about how often a real reader makes one. The test sets are invented and use the demonstration medicine catalogue. Speech to text is not measured (the speech bake-off has not been run).

A value "shown as sure" is wrong with nothing on the screen to say so: only the doctor's tick, which every part of a medicine needs, stands between it and the record. No software check can catch a confident misreading of one plain figure for another. A medicine the reader skips without saying so has nothing to tick, so before adding from a page, or from a dictation in which at least one medicine was found, the doctor must also tick that they have counted the medicines. That asks them to look; it does not find the missing one.`;

export function renderReport(history: readonly Entry[]) {
  return `${[
    INTRODUCTION,
    '## Latest',
    ...latest(history).map(section),
    '## Over time',
    table(
      [
        'Date',
        'Suite',
        'Reader',
        'Set',
        'Medicines',
        'Wrong',
        'Shown as sure',
        'No tick',
        'Missed silently',
      ],
      history.map((entry) => [
        entry.date,
        entry.suite,
        entry.reader,
        `\`${entry.set}\``,
        entry.score.medicines,
        total(entry.score, 'wrong'),
        total(entry.score, 'wrongUnmarked'),
        total(entry.score, 'wrongUnticked'),
        entry.score.omittedSilently,
      ]),
    ),
  ].join('\n\n')}\n`;
}
