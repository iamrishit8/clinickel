import { describe, expect, it } from 'vitest';
import {
  MAX_READ_ITEMS,
  tidyReading,
  type UncheckedField,
  type UncheckedReading,
} from './reading.ts';

const size = { width: 600, height: 800 };
const field = (
  text: string,
  certainty: UncheckedField['certainty'] = 'high',
  box: Partial<UncheckedField> = {},
): UncheckedField => ({
  text,
  certainty,
  left: 60,
  top: 80,
  right: 300,
  bottom: 120,
  ...box,
});
const absent = field('', 'absent');
const line = (over: Partial<UncheckedReading['medicines'][number]> = {}) => ({
  name: field('Febrinil'),
  strength: absent,
  form: absent,
  dose: absent,
  frequency: field('1-0-1'),
  duration: absent,
  instructions: absent,
  ...over,
});
const reading = (over: Partial<UncheckedReading> = {}): UncheckedReading => ({
  date: absent,
  complaints: [],
  examination: [],
  diagnosis: [],
  plan: [],
  vitals: [],
  medicines: [],
  followUp: absent,
  missed: false,
  ...over,
});
const read = (over: Partial<UncheckedReading>) => tidyReading(reading(over), size);

describe('what is taken from a page reader', () => {
  it('keeps where each thing was, as fractions of the page', () => {
    expect(read({ diagnosis: [field('  URTI \n ')] }).diagnosis).toEqual([
      {
        text: 'URTI',
        confidence: 'high',
        region: { left: 0.1, top: 0.1, right: 0.5, bottom: 0.15 },
      },
    ]);
  });

  it('drops a place that makes no sense and clips one that runs off the page', () => {
    const draft = read({
      date: field('2/1', 'high', { left: 900, right: 10 }),
      followUp: field('3 days', 'high', { right: 9000 }),
    });
    expect(draft.date?.region).toBeNull();
    expect(draft.followUp?.region?.right).toBe(1);
  });

  it('leaves blank what could not be read, whatever text came with it', () => {
    const [medicine] = read({
      medicines: [line({ duration: field('5 days', 'unreadable') })],
    }).medicines;
    expect(medicine?.duration).toMatchObject({ text: '', confidence: 'unreadable' });
  });

  it('never keeps a guessed medicine name', () => {
    const names = [field('Cet?'), field('Cetzen', 'unreadable'), absent, field('  ')];
    const { medicines } = read({ medicines: names.map((name) => line({ name })) });
    expect(medicines.map(({ name }) => name.text)).toEqual(['', '', '', '']);
    expect(medicines.every(({ name }) => name.confidence === 'unreadable')).toBe(true);
  });

  it('lowers the confidence of anything doubtful', () => {
    const draft = read({ plan: [field('rest?'), field('x'.repeat(400))] });
    expect(draft.plan.map((one) => one.confidence)).toEqual(['low', 'low']);
  });

  it('drops empty lines and says when something was left out', () => {
    const empty = line({ name: absent, frequency: absent });
    expect(read({ medicines: [empty] })).toMatchObject({ medicines: [], missed: false });
    const many = Array.from({ length: MAX_READ_ITEMS + 1 }, () => field('cough'));
    expect(read({ complaints: many }).missed).toBe(true);
  });
});
