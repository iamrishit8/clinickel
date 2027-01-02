/**
 * The reader's simulator: it needs no account and answers every photo with the same invented
 * reading, which matches the page drawn for the demo clinic. It does not look at the photo.
 */
import type { PageReader, RawReading, ReadCertainty, ReadField } from './reader.ts';

const at = (
  text: string,
  certainty: ReadCertainty,
  left: number,
  top: number,
  width: number,
): ReadField => ({ text, certainty, left, top, right: left + width, bottom: top + 44 });

const absent: ReadField = {
  text: '',
  certainty: 'absent',
  left: 0,
  top: 0,
  right: 0,
  bottom: 0,
};

/** Laid out for a page 600 by 800. */
const SAMPLE: RawReading = {
  date: at('2/1', 'medium', 450, 40, 90),
  complaints: [at('fever 3 days, sore throat', 'high', 60, 110, 400)],
  examination: [at('throat red, chest clear', 'medium', 60, 165, 380)],
  diagnosis: [at('URTI', 'high', 60, 220, 100)],
  plan: [at('warm saline gargle', 'high', 60, 520, 300)],
  vitals: [at('Temp 101 F', 'high', 60, 270, 170)],
  medicines: [
    {
      name: at('Febrinil', 'high', 110, 340, 140),
      strength: at('650', 'high', 260, 340, 60),
      form: at('Tab', 'high', 55, 340, 50),
      dose: absent,
      frequency: at('1-0-1', 'high', 330, 340, 90),
      duration: at('x 3 days', 'medium', 430, 340, 130),
      instructions: absent,
    },
    {
      name: at('Cetzen', 'low', 110, 400, 120),
      strength: at('10', 'medium', 260, 400, 45),
      form: at('Tab', 'high', 55, 400, 50),
      dose: absent,
      frequency: at('0-0-1', 'high', 330, 400, 90),
      duration: at('', 'unreadable', 430, 400, 110),
      instructions: absent,
    },
    {
      name: at('', 'unreadable', 110, 460, 180),
      strength: absent,
      form: at('Syp', 'medium', 55, 460, 50),
      dose: at('5 ml', 'medium', 300, 460, 70),
      frequency: at('SOS', 'high', 390, 460, 70),
      duration: absent,
      instructions: absent,
    },
  ],
  followUp: at('review after 3 days', 'high', 60, 590, 290),
  missed: false,
};

export const createDemoPageReader = (): PageReader => ({
  model: 'demonstration',
  demonstration: true,
  read: () => Promise.resolve(structuredClone(SAMPLE)),
});
