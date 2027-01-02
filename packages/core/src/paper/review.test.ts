import type { DraftField, PageReview, PaperDraft, PrescriptionLine } from '@clinickel/contracts';
import { describe, expect, it } from 'vitest';
import { emptyNote } from '../encounters/notes.ts';
import { addReadLines, addToNote, reviewKeys, reviewProblem } from './review.ts';

const read = (text: string, confidence: DraftField['confidence'] = 'high'): DraftField => ({
  text,
  confidence,
  region: null,
});

const draft: PaperDraft = {
  date: null,
  complaints: [read('fever')],
  examination: [read('throat red', 'medium')],
  diagnosis: [],
  plan: [],
  vitals: [read('Temp 101', 'low')],
  medicines: [
    {
      name: read('Febrinil'),
      strength: read('650'),
      form: read('Tab'),
      dose: null,
      frequency: read('1-0-1'),
      duration: null,
      instructions: null,
    },
  ],
  followUp: read('3 days', 'low'),
  missed: true,
};

const line: PrescriptionLine = {
  id: '0190f000-0000-7000-8000-000000000001',
  brand: 'Febrinil',
  salts: [{ name: 'Paracetamol', strength: '650 mg' }],
  form: 'tablet',
  dose: '',
  frequency: '1-0-1',
  food: null,
  duration: null,
  instructions: '',
};

const review: PageReview = {
  note: { complaints: ['fever'], examination: ['throat red'], diagnosis: [], plan: [] },
  followUp: 'Review after 3 days',
  medicines: [line],
  confirmed: [],
};
const ticked = { ...review, confirmed: reviewKeys(draft, review) };

describe('reviewing what was read from paper', () => {
  it('asks for every part of a medicine and for each doubtful item, even when sure', () => {
    expect(reviewKeys(draft, review)).toEqual([
      'examination.0',
      'followUp',
      'medicines.0.medicine',
      'medicines.0.dose',
      'medicines.0.frequency',
      'medicines.0.duration',
      'missed',
      'complete',
    ]);
  });

  it('asks nothing of what is left out', () => {
    const out = {
      ...review,
      note: { ...review.note, examination: [null] },
      followUp: null,
      medicines: [null],
    };
    expect(reviewKeys(draft, out)).toEqual(['missed', 'complete']);
  });

  it('asks for a count of the medicines even where none was read', () => {
    const none = { ...draft, medicines: [], missed: false };
    expect(reviewKeys(none, { ...review, medicines: [] })).toContain('complete');
  });

  it('accepts only a review with every tick', () => {
    expect(reviewProblem(draft, ticked)).toBeUndefined();
    for (const key of ticked.confirmed) {
      const confirmed = ticked.confirmed.filter((one) => one !== key);
      expect(reviewProblem(draft, { ...ticked, confirmed })).toBe('unconfirmed');
    }
  });

  it('refuses a review of something else, a blank and an unfinished line', () => {
    expect(reviewProblem(draft, { ...ticked, medicines: [] })).toBe('mismatch');
    expect(reviewProblem(draft, { ...ticked, followUp: ' ' })).toBe('blank');
    const unfinished = { ...line, frequency: '' };
    expect(reviewProblem(draft, { ...ticked, medicines: [unfinished] })).toBe('incomplete_line');
  });

  it('writes under what is in the note, the follow-up under the plan', () => {
    const note = addToNote({ ...emptyNote(), complaints: 'cough\n' }, review);
    expect(note).toEqual({
      complaints: 'cough\nfever',
      examination: 'throat red',
      diagnosis: '',
      plan: 'Review after 3 days',
    });
    expect(addToNote({ ...emptyNote(), complaints: 'x'.repeat(3999) }, review)).toBeNull();
  });

  it('leaves a medicine already prescribed as it is, and keeps one written twice', () => {
    const twice = addReadLines([], [line, null, { ...line, frequency: '0-0-1' }]);
    expect(twice?.items).toHaveLength(2);
    const again = addReadLines([line], [{ ...line, frequency: 'SOS' }]);
    expect(again).toMatchObject({ items: [line], added: [] });
    expect(again?.alreadyThere).toHaveLength(1);
    expect(
      addReadLines(
        Array.from({ length: 30 }, () => line),
        [{ ...line, brand: 'Other' }],
      ),
    ).toBeNull();
  });
});
