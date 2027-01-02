/**
 * The accuracy scorecard (docs/TESTING.md).
 *
 * `node apps/server/src/accuracy/scorecard.ts`            the recorded test sets; needs no key
 * `… scorecard.ts dictation`                              the real reader on the set's transcripts
 * `… scorecard.ts photos <folder>`                        the real reader on your own photos
 */
import { join, resolve } from 'node:path';
import { claudeReaderWithKey, claudeSpokenReaderWithKey } from '@clinickel/adapters';
import { entryOf, FILES, record, recordNews } from './card.ts';
import { runDictation, runPhotos } from './run.ts';
import { demoCatalogue, dictationSet, loadSet, photoSet } from './sets.ts';

const [what, folder] = process.argv.slice(2);
const say = (text: string) => process.stdout.write(`${text}\n`);

if (!what) {
  say(`Measurements added to the history: ${String(await recordNews())}`);
} else {
  const key = process.env.CLINICKEL_CLAUDE_API_KEY;
  if (!key || (what !== 'dictation' && !(what === 'photos' && folder))) {
    process.stderr.write(
      'Give `dictation`, or `photos <folder>`, and set CLINICKEL_CLAUDE_API_KEY.\n',
    );
    process.exit(1);
  }
  const catalogue = await demoCatalogue();
  if (what === 'dictation') {
    const reader = claudeSpokenReaderWithKey(key);
    const { set, text } = await loadSet(FILES.dictation, dictationSet);
    const run = await runDictation(catalogue, set, reader);
    await record([entryOf('dictation', reader.model, text, run)]);
  } else {
    const reader = claudeReaderWithKey(key);
    const from = resolve(folder ?? '');
    const { set, text } = await loadSet(join(from, 'cases.json'), photoSet);
    const run = await runPhotos(catalogue, from, set, reader);
    await record([entryOf('photos', reader.model, text, run)]);
  }
}
say(`See ${FILES.report}`);
