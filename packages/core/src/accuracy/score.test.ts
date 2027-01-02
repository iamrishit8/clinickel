import type { DraftField, DraftMedicine, MedicineMatching, PaperDraft } from '@clinickel/contracts';
import { describe, expect, it } from 'vitest';
import { createNameIndex, matchMedicine } from '../paper/match.ts';
import { medicineKey } from '../prescribing/medicine.ts';
import {
  addToScore,
  emptyScore,
  offeredMedicines,
  pairMedicines,
  type TrueMedicine,
} from './score.ts';

const medicine = (brand: string, salt: string, strength: string) => ({
  id: brand,
  brand,
  salts: [{ name: salt, strength }],
  form: 'tablet' as const,
  source: 'reference' as const,
});
const febrinil = medicine('Febrinil', 'Paracetamol', '650 mg');
const cetzen = medicine('Cetzen', 'Cetirizine', '10 mg');
const index = createNameIndex([febrinil, cetzen]);

const match = (draft: PaperDraft): MedicineMatching[] =>
  draft.medicines.map((line) =>
    matchMedicine(line, { catalogues: [index], prescribed: new Map(), adult: true }),
  );

const field = (text: string, confidence: DraftField['confidence'] = 'high'): DraftField => ({
  text,
  confidence,
  region: null,
});

const line = (name: string, frequency: DraftField): DraftMedicine => ({
  name: field(name),
  strength: null,
  form: null,
  dose: null,
  frequency,
  duration: field('x 3 days'),
  instructions: null,
});

const draft = (...medicines: DraftMedicine[]): PaperDraft => ({
  date: null,
  complaints: [],
  examination: [],
  diagnosis: [],
  plan: [],
  vitals: [],
  medicines,
  followUp: null,
  missed: false,
});

const truly = (one: typeof febrinil, frequency: string): TrueMedicine => ({
  name: one.brand,
  medicine: medicineKey(one),
  strength: '',
  dose: '',
  frequency,
  duration: '3 days',
  instructions: '',
});

const scored = (read: PaperDraft, truth: TrueMedicine[]) =>
  addToScore(emptyScore(), offeredMedicines(read, match), truth, read.missed);

describe('the accuracy score', () => {
  it('counts the same thing written two ways as right', () => {
    const score = scored(draft(line('Febrinil', field('b.d.'))), [truly(febrinil, 'BD')]);
    expect(score.parts.frequency).toMatchObject({ right: 1, wrong: 0 });
    expect(score.parts.duration).toMatchObject({ right: 1, wrong: 0 });
    expect(score.parts.medicine.right).toBe(1);
  });

  it('tells a wrong value that looks sure from one that is doubted', () => {
    const sure = scored(draft(line('Febrinil', field('1-0-1'))), [truly(febrinil, '1-1-1')]);
    expect(sure.parts.frequency).toMatchObject({ wrong: 1, wrongUnmarked: 1, wrongUnticked: 0 });
    const doubted = scored(draft(line('Febrinil', field('1-0-1', 'low'))), [
      truly(febrinil, '1-1-1'),
    ]);
    expect(doubted.parts.frequency).toMatchObject({ wrong: 1, wrongUnmarked: 0 });
  });

  it('counts a blank where something was written, and nothing where nothing was', () => {
    const score = scored(draft(line('Febr?', field(''))), [truly(febrinil, 'OD')]);
    expect(score.parts.medicine).toMatchObject({ blank: 1, wrong: 0 });
    expect(score.parts.frequency.blank).toBe(1);
    expect(score.parts.dose).toEqual(emptyScore().parts.dose);
  });

  it('pairs by what agrees, so a line missed does not throw out the next', () => {
    const read = draft(line('Cetzen', field('0-0-1')));
    const truth = [truly(febrinil, '1-0-1'), truly(cetzen, '0-0-1')];
    expect(pairMedicines(offeredMedicines(read, match), truth)).toEqual([[0, 1]]);
    expect(scored(read, truth)).toMatchObject({ omitted: 1, omittedSilently: 1, invented: 0 });
    expect(scored({ ...read, missed: true }, truth)).toMatchObject({
      omitted: 1,
      omittedSilently: 0,
    });
  });

  it('counts every part of a line made up as wrong', () => {
    const score = scored(draft(line('Cetzen', field('0-0-1'))), []);
    expect(score.invented).toBe(1);
    expect(score.parts.medicine).toMatchObject({ wrong: 1, wrongUnticked: 0 });
    expect(score.parts.frequency.wrong).toBe(1);
  });
});
