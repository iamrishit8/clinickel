import { describe, expect, it } from 'vitest';
import { splitDictation } from './headings.ts';
import { scoreClip } from './score.ts';

describe('splitting what was dictated', () => {
  it('sorts by the headings said, in English or Hindi', () => {
    expect(
      splitDictation('Complaints: बुखार और खांसी। जांच, throat लाल है. Plan: rest, fluids.'),
    ).toEqual([
      { section: 'complaints', text: 'बुखार और खांसी।' },
      { section: 'examination', text: 'throat लाल है.' },
      { section: 'plan', text: 'rest, fluids.' },
    ]);
  });

  it('leaves words with no heading to be placed by the doctor', () => {
    expect(splitDictation('Fever since Monday. Diagnosis: viral fever')).toEqual([
      { section: null, text: 'Fever since Monday.' },
      { section: 'diagnosis', text: 'viral fever' },
    ]);
  });

  it('does not take a heading word used in a sentence for a heading', () => {
    for (const said of ['जांच करवाएं', 'Explained the plan, agreed', 'Plan to admit']) {
      expect(splitDictation(said)).toEqual([{ section: null, text: said }]);
    }
    expect(splitDictation('  ')).toEqual([]);
  });
});

describe('scoring a speech service', () => {
  it('finds no errors where only punctuation, case and digit script differ', () => {
    expect(
      scoreClip('Paracetamol 500 mg, दिन में दो बार', 'paracetamol ५०० mg दिन में दो बार।', ['500 mg']),
    ).toEqual({
      words: 7,
      wordErrors: 0,
      terms: 1,
      missedTerms: [],
      inventedNumbers: [],
    });
  });

  it('shows a changed dose and a lost medicine name', () => {
    expect(
      scoreClip('Azithral 250 for 3 days', 'Azithro 500 for 3 days', ['Azithral', '250']),
    ).toEqual({
      words: 5,
      wordErrors: 2,
      terms: 2,
      missedTerms: ['Azithral', '250'],
      inventedNumbers: ['500'],
    });
  });

  it('keeps a decimal point', () => {
    expect(scoreClip('2.5 ml.', '25 ml', []).inventedNumbers).toEqual(['25']);
  });
});
