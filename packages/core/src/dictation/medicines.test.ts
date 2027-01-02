import { describe, expect, it } from 'vitest';
import { tidySpoken, type UncheckedSpoken, type UncheckedSpokenField } from './medicines.ts';

const said = (text: string, heard = text): UncheckedSpokenField => ({
  text,
  heard,
  certainty: 'high',
});
const absent: UncheckedSpokenField = { text: '', heard: '', certainty: 'absent' };
const line = (parts: Partial<UncheckedSpoken['medicines'][number]>) => ({
  name: said('Febrinil'),
  strength: absent,
  form: absent,
  dose: absent,
  frequency: absent,
  duration: absent,
  instructions: absent,
  ...parts,
});
const words = 'Febrinil 650, दिन में तीन बार, paanch din. Cetzen 10 at night.';
const first = (parts: Parameters<typeof line>[0]) => {
  const { draft, heard } = tidySpoken({ medicines: [line(parts)], missed: false }, words);
  return { medicine: draft.medicines[0], heard: heard[0] };
};

describe('medicines read from a dictation', () => {
  it('keeps what the words bear out, with the words it came from', () => {
    const { medicine, heard } = first({
      strength: said('650'),
      frequency: said('TDS', 'दिन में तीन बार'),
    });
    expect(medicine?.name).toMatchObject({ text: 'Febrinil', confidence: 'high' });
    expect(medicine?.strength).toMatchObject({ text: '650', confidence: 'high' });
    expect(medicine?.frequency).toMatchObject({ text: 'TDS', confidence: 'medium' });
    expect(heard).toMatchObject({ name: 'Febrinil', frequency: 'दिन में तीन बार' });
  });

  it('blanks a name that was not said, however close', () => {
    const { medicine } = first({ name: said('Febrinil Plus', 'Febrinil') });
    expect(medicine?.name).toMatchObject({ text: '', confidence: 'unreadable' });
  });

  it('blanks a part whose words are not in the transcript', () => {
    const { medicine, heard } = first({ dose: said('2 tablets'), duration: said('5 days', '') });
    expect(medicine?.dose).toMatchObject({ text: '', confidence: 'unreadable' });
    expect(medicine?.duration).toMatchObject({ text: '' });
    expect(heard?.dose).toBeUndefined();
  });

  it('blanks other figures than were said, and doubts figures said in words', () => {
    const { medicine } = first({
      strength: said('500', 'Febrinil 650'),
      duration: said('5 days', 'paanch din'),
    });
    expect(medicine?.strength).toMatchObject({ text: '' });
    expect(medicine?.duration).toMatchObject({ text: '5 days', confidence: 'low' });
  });

  it('drops a line with nothing in it', () => {
    const reading = { medicines: [line({ name: absent })], missed: true };
    const { draft, heard } = tidySpoken(reading, words);
    expect(draft.medicines).toEqual([]);
    expect(heard).toEqual([]);
    expect(draft.missed).toBe(true);
  });
});
