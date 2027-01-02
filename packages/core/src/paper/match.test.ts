import type { DraftField, DraftMedicine, Medicine, MedicineForm } from '@clinickel/contracts';
import { describe, expect, it } from 'vitest';
import { medicineKey } from '../prescribing/medicine.ts';
import { writtenKey } from './learning.ts';
import { createNameIndex, matchMedicine } from './match.ts';

let ids = 0;
const medicine = (
  brand: string | null,
  salts: [string, string][],
  form: MedicineForm = 'tablet',
): Medicine => ({
  id: String(++ids),
  brand,
  salts: salts.map(([name, strength]) => ({ name, strength })),
  form,
  source: 'reference',
});

const febrinil500 = medicine('Febrinil', [['Paracetamol', '500 mg']]);
const febrinil650 = medicine('Febrinil', [['Paracetamol', '650 mg']]);
const syrup = medicine('Febrinil', [['Paracetamol', '250 mg/5 ml']], 'syrup');
const plain = medicine(null, [['Paracetamol', '650 mg']]);
const cetzen = medicine('Cetzen', [['Cetirizine', '10 mg']]);
const levzen = medicine('Levzen', [['Levocetirizine', '5 mg']]);
const moxilin = medicine('Moxilin', [['Amoxicillin', '500 mg']], 'capsule');
const moxilinCv = medicine('Moxilin CV', [
  ['Amoxicillin', '500 mg'],
  ['Clavulanic acid', '125 mg'],
]);
const deksun = medicine('Deksun', [['Cholecalciferol', '60000 IU']], 'capsule');
const catalogue = createNameIndex([
  febrinil500,
  febrinil650,
  syrup,
  plain,
  cetzen,
  levzen,
  moxilin,
  moxilinCv,
  deksun,
]);

const field = (text: string, confidence: DraftField['confidence'] = 'high'): DraftField => ({
  text,
  confidence,
  region: null,
});

function match(
  written: { name: string; strength?: string; form?: string },
  { adult = true, often = [] as Medicine[] } = {},
) {
  const line: DraftMedicine = {
    name: written.name ? field(written.name) : field('', 'unreadable'),
    strength: written.strength === undefined ? null : field(written.strength),
    form: written.form === undefined ? null : field(written.form),
    dose: null,
    frequency: null,
    duration: null,
    instructions: null,
  };
  return matchMedicine(line, {
    catalogues: [catalogue],
    prescribed: new Map(often.map((one) => [medicineKey(one), 3])),
    adult,
  });
}

describe('matching a medicine read from paper', () => {
  it('suggests the one medicine that name, strength and form say', () => {
    const found = match({ name: 'Febrinil', strength: '650', form: 'Tab' });
    expect(found.suggested?.medicine).toBe(febrinil650);
    expect(found.doubts).toEqual([]);
    expect(match({ name: 'Tab. febrinil 500mg' }).suggested?.medicine).toBe(febrinil500);
    expect(match({ name: 'Febrinil', strength: '250/5', form: 'Syp' }).suggested?.medicine).toBe(
      syrup,
    );
    expect(match({ name: 'Deksun', strength: '60,000 IU' }).suggested?.medicine).toBe(deksun);
  });

  it('matches nothing when the name was not read, whatever the doctor usually writes', () => {
    expect(match({ name: '', strength: '650' }, { often: [febrinil650] })).toMatchObject({
      suggested: null,
      others: [],
      doubts: ['name_unread'],
    });
    expect(match({ name: 'Zzyzx' }).doubts).toEqual(['not_found']);
  });

  it('never suggests a name that only resembles one, but lists it', () => {
    const found = match({ name: 'Febrnil', strength: '650' }, { often: [febrinil650] });
    expect(found.suggested).toBeNull();
    expect(found.others[0]?.medicine).toBe(febrinil650);
    expect(found.doubts).toContain('name_differs');
  });

  it('never suggests another strength or form than the one written', () => {
    const strength = match({ name: 'Febrinil', strength: '625', form: 'Tab' });
    expect(strength.suggested).toBeNull();
    expect(strength.doubts).toContain('strength_differs');
    expect(match({ name: 'Cetzen', form: 'Syp' }).suggested).toBeNull();
    expect(match({ name: 'Cetzen', strength: '10 g' }).suggested).toBeNull();
    expect(match({ name: 'Cetzen', strength: '??' }).doubts).toContain('strength_unread');
  });

  it('takes habit only for what the paper left open, and only for an adult', () => {
    const habit = { often: [febrinil650] };
    const found = match({ name: 'Febrinil', form: 'Tab' }, habit);
    expect(found.suggested?.medicine).toBe(febrinil650);
    expect(found.doubts).toEqual(['strength_not_written', 'several']);
    expect(
      match({ name: 'Febrinil', form: 'Tab' }, { ...habit, adult: false }).suggested,
    ).toBeNull();
    expect(match({ name: 'Febrinil', form: 'Tab' }).suggested).toBeNull();
    // Habit does not overrule what is written.
    expect(
      match({ name: 'Febrinil', strength: '500', form: 'Tab' }, habit).suggested?.medicine,
    ).toBe(febrinil500);
  });

  it('flags names that look or sound alike, even when read exactly', () => {
    const found = match({ name: 'Cetzen', strength: '10' });
    expect(found.suggested?.medicine).toBe(cetzen);
    expect(found.doubts).toEqual(['look_alike']);
    expect(found.lookAlikes).toEqual(['Levzen']);
    // A strength the paper rules out is not offered beside the suggestion.
    expect(match({ name: 'Febrinil', strength: '650', form: 'Tab' }).others).toEqual([]);
    expect(match({ name: 'Moxilin', strength: '500' }).lookAlikes).toContain('Moxilin CV');
  });

  it('reads a combination written by its total, and a medicine written by its salt', () => {
    const total = match({ name: 'Moxilin CV', strength: '625' });
    expect(total.suggested?.medicine).toBe(moxilinCv);
    expect(total.doubts).toContain('strength_total');
    expect(match({ name: 'Paracetamol', strength: '650' }).suggested?.medicine).toBe(plain);
  });

  it('keeps figures that are part of a name', () => {
    const named = medicine('Calcirol 500', [['Calcium carbonate', '500 mg']]);
    const found = matchMedicine(
      {
        name: field('Calcirol 500'),
        strength: null,
        form: null,
        dose: null,
        frequency: null,
        duration: null,
        instructions: null,
      },
      { catalogues: [createNameIndex([named])], prescribed: new Map(), adult: true },
    );
    expect(found.suggested?.medicine).toBe(named);
  });

  it('flags a reading the reader was unsure of', () => {
    const line = { name: 'Deksun' };
    expect(match(line).doubts).not.toContain('unsure_reading');
    const found = matchMedicine(
      {
        name: field('Deksun', 'low'),
        strength: null,
        form: null,
        dose: null,
        frequency: null,
        duration: null,
        instructions: null,
      },
      { catalogues: [catalogue], prescribed: new Map(), adult: true },
    );
    expect(found.doubts).toContain('unsure_reading');
  });
});

describe("the doctor's earlier choice for the same writing", () => {
  const line = (name: string, strength?: string): DraftMedicine => ({
    name: field(name),
    strength: strength === undefined ? null : field(strength),
    form: null,
    dose: null,
    frequency: null,
    duration: null,
    instructions: null,
  });
  const chose = (
    written: DraftMedicine,
    chosen: Medicine,
    { adult = true, then = true, now = written } = {},
  ) =>
    matchMedicine(now, {
      catalogues: [catalogue],
      prescribed: new Map(),
      adult,
      learnt: new Map([[writtenKey(written), { medicine: medicineKey(chosen), adult: then }]]),
    });

  it('is suggested for an abbreviation, and said to be from before', () => {
    const { suggested, doubts } = chose(line('PCM', '650'), febrinil650);
    expect(suggested?.medicine).toBe(febrinil650);
    expect(doubts).toContain('learnt');
    expect(doubts).not.toContain('not_found');
  });

  it('settles between strengths for an adult only', () => {
    expect(chose(line('Febrinil'), febrinil500).suggested?.medicine).toBe(febrinil500);
    expect(chose(line('Febrinil'), febrinil500, { adult: false }).suggested).toBeNull();
    expect(chose(line('Febrinil'), febrinil500, { then: false }).suggested).toBeNull();
  });

  it('never goes against the paper', () => {
    expect(chose(line('Febrinil', '650'), febrinil500).suggested?.medicine).toBe(febrinil650);
    expect(chose(line('PCM', '650'), febrinil500).suggested).toBeNull();
    // Another medicine in place of the one written out is a decision, not a reading.
    expect(chose(line('Cetzen'), febrinil500).suggested?.medicine).toBe(cetzen);
    expect(chose(line('Bruzen'), cetzen).suggested).toBeNull();
    // Only the very same writing.
    expect(chose(line('PCM'), febrinil650, { now: line('PCN') }).suggested).toBeNull();
  });
});
