import type { DraftField, DraftMedicine, PaperDraft, PrescriptionLine } from '@clinickel/contracts';
import { describe, expect, it } from 'vitest';
import { medicineKey } from '../prescribing/medicine.ts';
import { applyLearnt, isShortFor, learnFrom, writtenKey, type PastReview } from './learning.ts';

const field = (text: string): DraftField => ({ text, confidence: 'high', region: null });

const draft = (more: Partial<PaperDraft> = {}): PaperDraft => ({
  date: null,
  complaints: [],
  examination: [],
  diagnosis: [],
  plan: [],
  vitals: [],
  medicines: [],
  followUp: null,
  missed: false,
  ...more,
});

const note = (read: string, kept: string | null): PastReview => ({
  draft: draft({ complaints: [field(read)] }),
  review: {
    note: { complaints: [kept], examination: [], diagnosis: [], plan: [] },
    medicines: [],
  },
  adult: true,
});

const filled = (past: PastReview[], read: string) =>
  applyLearnt(draft({ complaints: [field(read)] }), learnFrom(past))['complaints.0'];

const medicine = (parts: Partial<Record<keyof DraftMedicine, string>>): DraftMedicine => ({
  name: field(parts.name ?? 'Febrinil'),
  strength: null,
  form: null,
  dose: parts.dose ? field(parts.dose) : null,
  frequency: parts.frequency ? field(parts.frequency) : null,
  duration: parts.duration ? field(parts.duration) : null,
  instructions: parts.instructions ? field(parts.instructions) : null,
});

const line = (more: Partial<PrescriptionLine> = {}): PrescriptionLine => ({
  id: '00000000-0000-4000-8000-000000000000',
  brand: 'Febrinil',
  salts: [{ name: 'Paracetamol', strength: '650 mg' }],
  form: 'tablet',
  dose: '1',
  frequency: '1-0-1',
  food: null,
  duration: null,
  instructions: '',
  ...more,
});

const prescribed = (read: DraftMedicine, kept: PrescriptionLine | null): PastReview => ({
  draft: draft({ medicines: [read] }),
  review: {
    note: { complaints: [], examination: [], diagnosis: [], plan: [] },
    medicines: [kept],
  },
  adult: true,
});

const filledLine = (past: PastReview[], parts: Partial<Record<keyof DraftMedicine, string>>) =>
  applyLearnt(draft({ medicines: [medicine(parts)] }), learnFrom(past));

describe('what is short for what', () => {
  it('takes letters that begin the words, in order', () => {
    expect(isShortFor('HTN', 'hypertension')).toBe(true);
    expect(isShortFor('h/o', 'history of')).toBe(true);
    expect(isShortFor('k/c/o', 'known case of')).toBe(true);
    expect(isShortFor('SOB', 'shortness of breath')).toBe(true);
    expect(isShortFor('DM', 'diabetes mellitus')).toBe(true);
    expect(isShortFor('DM', 'mellitus diabetes')).toBe(false);
    expect(isShortFor('HTN', 'hypertension since Monday')).toBe(false);
    expect(isShortFor('pt', 'pt')).toBe(false);
  });
});

describe('learning from corrected notes', () => {
  it('writes an abbreviation out wherever it is read again', () => {
    const past = [note('k/c/o HTN, on treatment', 'known case of hypertension, on treatment')];
    expect(filled(past, 'HTN for 2 years.')).toBe('hypertension for 2 years.');
    expect(filled(past, 'k/c/o asthma')).toBe('known case of asthma');
    expect(filled(past, 'fever')).toBeUndefined();
  });

  it('puts right a letter read wrongly in a long word', () => {
    expect(filled([note('fevar and cough', 'fever and cough')], 'high fevar')).toBe('high fever');
  });

  it.each([
    ['left knee pain', 'right knee pain'],
    ['knee pain', 'knee painless'],
    ['febrile', 'afebrile'],
    ['hypertension', 'hypotension'],
    ['no cough', 'cough'],
    ['fever 3 days', 'fever 5 days'],
    ['DM', 'diabetes mellitus 2'],
    ['murmur', 'murmurs'],
  ])('carries nothing from %s made %s', (read, kept) => {
    expect(filled([note(read, kept)], read)).toBeUndefined();
  });

  it('forgets once the reading is kept as it is, and ignores what was left out', () => {
    const learnt = note('HTN', 'hypertension');
    expect(filled([learnt, note('HTN', null)], 'HTN')).toBe('hypertension');
    expect(filled([learnt, note('HTN', 'HTN')], 'HTN')).toBeUndefined();
  });

  it('keeps capitals with a vowel apart from the word they spell', () => {
    const past = [note('SOB', 'shortness of breath')];
    expect(filled(past, 'SOB')).toBe('shortness of breath');
    expect(filled(past, 'sob')).toBeUndefined();
  });
});

describe('learning from corrected medicines', () => {
  it('remembers which medicine was meant, until the words are added as written', () => {
    const read = medicine({ name: 'PCM' });
    const chosen = prescribed(read, line());
    expect(learnFrom([chosen]).medicines.get(writtenKey(read))).toEqual({
      medicine: medicineKey(line()),
      adult: true,
    });
    const asWritten = prescribed(read, line({ brand: 'PCM', salts: [], form: null }));
    expect(learnFrom([chosen, asWritten]).medicines.size).toBe(0);
  });

  it("learns a doctor's own notation for how often and how long", () => {
    const past = [
      prescribed(
        medicine({ frequency: 'BBF', duration: 'x 5/7' }),
        line({ frequency: '1-0-0', duration: { count: 5, unit: 'days' } }),
      ),
    ];
    expect(filledLine(past, { frequency: 'bbf', duration: 'x 5/7' })).toEqual({
      'medicines.0.frequency': '1-0-0',
      'medicines.0.duration': '5 days',
    });
  });

  it('never learns a dose, or a change to what was already understood', () => {
    const past = [
      prescribed(
        medicine({ dose: 'i', frequency: 'tds', duration: '3 days' }),
        line({ dose: '2', frequency: 'bd', duration: { count: 5, unit: 'days' } }),
      ),
    ];
    expect(filledLine(past, { dose: 'i', frequency: 'tds', duration: '3 days' })).toEqual({});
  });

  it('brings in no figure that was not read', () => {
    const past = [
      prescribed(
        medicine({ duration: '5/7', instructions: 'a/c' }),
        line({ duration: { count: 7, unit: 'days' }, instructions: 'after 2 hours' }),
      ),
    ];
    expect(filledLine(past, { duration: '5/7', instructions: 'a/c' })).toEqual({});
  });
});
