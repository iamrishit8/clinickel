/**
 * The simulator: it needs no account and knows only the medicines of the dictation simulator's
 * recording. It gives those whose names are in the words, and nothing else.
 */
import type { SpokenField, SpokenReader } from './spoken.ts';

const said = (text: string, heard = text): SpokenField => ({ text, heard, certainty: 'high' });
const absent: SpokenField = { text: '', heard: '', certainty: 'absent' };

const SAMPLE = [
  {
    name: said('Febrinil'),
    strength: said('650'),
    form: said('tablet'),
    dose: said('1 tablet'),
    frequency: said('TDS', 'दिन में तीन बार'),
    duration: said('3 days'),
    instructions: said('खाने के बाद'),
  },
  {
    name: said('Cetzen'),
    strength: said('10'),
    form: absent,
    dose: absent,
    frequency: said('0-0-1', 'रात को एक'),
    duration: said('5 days'),
    instructions: absent,
  },
];

export const createDemoSpokenReader = (): SpokenReader => ({
  model: 'demonstration',
  demonstration: true,
  read: (transcript) =>
    Promise.resolve({
      medicines: structuredClone(SAMPLE.filter(({ name }) => transcript.includes(name.text))),
      missed: false,
    }),
});
