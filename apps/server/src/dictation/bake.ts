/** `node apps/server/src/dictation/bake.ts <folder>`: runs the bake-off with the keys that are set. */
import { resolve } from 'node:path';
import { deepgramTranscriber, sarvamTranscriber } from '@clinickel/adapters';
import { bakeOff, bakeTable } from './bakeoff.ts';

const [folder] = process.argv.slice(2);
const sarvam = process.env.CLINICKEL_SARVAM_API_KEY;
const deepgram = process.env.CLINICKEL_DEEPGRAM_API_KEY;
const candidates = [
  ...(sarvam ? [sarvamTranscriber(sarvam)] : []),
  ...(deepgram ? [deepgramTranscriber(deepgram)] : []),
];
if (!folder || candidates.length === 0) {
  process.stderr.write(
    'Give the folder of recordings, and set CLINICKEL_SARVAM_API_KEY, CLINICKEL_DEEPGRAM_API_KEY or both.\n',
  );
  process.exit(1);
}
process.stdout.write(`${bakeTable(await bakeOff(resolve(folder), candidates))}\n`);
