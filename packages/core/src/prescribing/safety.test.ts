import type { PrescriptionLine } from '@clinickel/contracts';
import { describe, expect, it } from 'vitest';
import {
  checkSafety,
  needsReason,
  overrideFor,
  unexplained,
  type SafetyKnowledge,
  type SafetyQuestion,
} from './safety.ts';

const knowledge: SafetyKnowledge = {
  updatedOn: '2027-01-01',
  salts: [
    { name: 'Amoxicillin', aliases: ['Amoxycillin'], classes: ['Penicillin'] },
    { name: 'Ampicillin', classes: ['Penicillin'] },
    { name: 'Cefixime', classes: ['Cephalosporin'] },
    { name: 'Ibuprofen', classes: ['NSAID'] },
    { name: 'Diclofenac', classes: ['NSAID'] },
    { name: 'Paracetamol', classes: [] },
    { name: 'Clopidogrel', classes: [] },
    { name: 'Metformin', classes: [] },
  ],
  classes: [
    { name: 'Penicillin', aliases: ['Penicillins'], duplicates: true, allergyGroup: true },
    { name: 'Cephalosporin', allergyGroup: true },
    { name: 'NSAID', duplicates: true, allergyGroup: true },
  ],
  interactions: [{ between: ['NSAID', 'Clopidogrel'], severity: 'moderate', note: 'Bleeding.' }],
  crossAllergies: [
    { allergy: 'Penicillin', takes: 'Cephalosporin', severity: 'moderate', note: 'Cross.' },
  ],
};

type Line = SafetyQuestion['lines'][number];

const line = (
  id: string,
  salts: string[],
  { brand = null as string | null, form = 'tablet' as PrescriptionLine['form'] } = {},
): Line => ({ id, brand, form, salts: salts.map((name) => ({ name, strength: '1 mg' })) });
const typed = (id: string, brand: string): Line => ({ id, brand, form: null, salts: [] });

const check = (question: Partial<SafetyQuestion>) =>
  checkSafety({
    lines: [],
    current: [],
    allergies: { recorded: true, names: [] },
    knowledge,
    brands: [{ brand: 'Moxilin', salts: ['Amoxicillin'] }],
    today: '2027-01-02',
    ...question,
  });

const found = (question: Partial<SafetyQuestion>) =>
  check(question).warnings.map(({ kind, severity }) => `${kind}:${severity}`);

describe('what was not checked', () => {
  it('is nothing where everything is known', () => {
    expect(check({ lines: [line('1', ['Paracetamol'])] })).toEqual({
      warnings: [],
      notChecked: [],
    });
  });

  it('includes a missing database', () => {
    expect(check({ knowledge: null, brands: [], lines: [line('1', ['Paracetamol'])] })).toEqual({
      warnings: [],
      notChecked: [{ what: 'database_missing' }],
    });
  });

  it('includes a database long out of date, which still warns', () => {
    const report = check({
      today: '2027-07-15',
      lines: [line('1', ['Ibuprofen']), line('2', ['Clopidogrel'])],
    });
    expect(report.notChecked).toEqual([{ what: 'database_stale' }]);
    expect(report.warnings).toHaveLength(1);
  });

  it('includes a medicine with a salt nobody knows', () => {
    expect(check({ lines: [line('1', ['Paracetamol', 'Novelol'])] }).notChecked).toEqual([
      { what: 'medicine', name: 'Paracetamol 1 mg + Novelol 1 mg' },
    ]);
  });

  it('includes a typed name, even one that looks familiar', () => {
    expect(check({ lines: [typed('1', 'Moxilin')] }).notChecked).toEqual([
      { what: 'medicine', name: 'Moxilin' },
    ]);
  });

  it('includes allergies never asked about', () => {
    expect(check({ allergies: { recorded: false, names: [] } }).notChecked).toEqual([
      { what: 'allergies_not_recorded' },
    ]);
  });

  it('includes an allergy the database cannot place', () => {
    for (const name of ['Dust', 'penicillin, as a child']) {
      expect(check({ allergies: { recorded: true, names: [name] } }).notChecked).toEqual([
        { what: 'allergy', name },
      ]);
    }
  });

  it('includes a current medicine the database cannot place', () => {
    expect(check({ current: ['BP tablet', 'Metformin 500 mg'] }).notChecked).toEqual([
      { what: 'current_medicine', name: 'BP tablet' },
    ]);
  });
});

describe('allergies', () => {
  const allergic = (name: string, ...lines: Line[]) =>
    found({ allergies: { recorded: true, names: [name] }, lines });

  it.each([
    ['the salt itself', 'Amoxicillin', line('1', ['Amoxicillin'])],
    ['another spelling', 'amoxycillin', line('1', ['Amoxicillin'])],
    ['its group', 'Penicillins', line('1', ['Amoxicillin'])],
    ['another of its group', 'Ampicillin', line('1', ['Amoxicillin'])],
    ['a brand', 'Moxilin', line('1', ['Amoxicillin'])],
    ['a name among other words', 'penicillin (rash)', line('1', ['Amoxicillin'])],
    ['a typed medicine of that name', 'Wonder balm', typed('1', 'wonder  balm')],
    ['a typed brand', 'penicillin', typed('1', 'Moxilin 500')],
  ])('warns for %s', (_, allergy, medicine) => {
    expect(allergic(allergy, medicine)).toEqual(['allergy:severe']);
  });

  it('warns without a database when the names are the same', () => {
    expect(
      found({
        knowledge: null,
        brands: [],
        allergies: { recorded: true, names: ['Amoxicillin'] },
        lines: [line('1', ['Amoxicillin'])],
      }),
    ).toEqual(['allergy:severe']);
  });

  it('warns less of a related group', () => {
    expect(allergic('penicillin', line('1', ['Cefixime']))).toEqual(['allergy:moderate']);
  });

  it('shows one against a current medicine without asking this prescription to explain', () => {
    expect(
      found({ allergies: { recorded: true, names: ['Ibuprofen'] }, current: ['Ibuprofen'] }),
    ).toEqual(['allergy:moderate']);
  });

  it('is quiet about an unrelated medicine', () => {
    expect(allergic('penicillin', line('1', ['Paracetamol']))).toEqual([]);
  });
});

describe('duplicate medicines', () => {
  it('are severe for one salt on two lines, in a combination too', () => {
    const report = check({
      lines: [line('1', ['Paracetamol']), line('2', ['Ibuprofen', 'Paracetamol'])],
    });
    expect(report.warnings).toMatchObject([
      { kind: 'duplicate', severity: 'severe', about: ['paracetamol'], lines: ['1', '2'] },
    ]);
  });

  it('are moderate for two of one group', () => {
    expect(found({ lines: [line('1', ['Ibuprofen']), line('2', ['Diclofenac'])] })).toEqual([
      'duplicate:moderate',
    ]);
  });

  it('are not found within one combination', () => {
    expect(found({ lines: [line('1', ['Amoxicillin', 'Ampicillin'])] })).toEqual([]);
  });

  it('matter less on the skin', () => {
    const gel = line('2', ['Diclofenac'], { form: 'gel' });
    expect(found({ lines: [line('1', ['Diclofenac']), gel] })).toEqual(['duplicate:minor']);
  });

  it('are moderate against what the patient already takes', () => {
    expect(found({ lines: [line('1', ['Metformin'])], current: ['metformin 500'] })).toEqual([
      'duplicate:moderate',
    ]);
  });

  it('are found for one name typed twice', () => {
    expect(found({ lines: [typed('1', 'Gargle mix'), typed('2', 'gargle mix')] })).toEqual([
      'duplicate:severe',
    ]);
  });
});

describe('interactions', () => {
  it('are found by group, either way round and with current medicines', () => {
    for (const question of [
      { lines: [line('1', ['Ibuprofen']), line('2', ['Clopidogrel'])] },
      { lines: [line('1', ['Clopidogrel']), line('2', ['Ibuprofen'])] },
      { lines: [line('1', ['Clopidogrel'])], current: ['Ibuprofen 400 mg'] },
      { lines: [line('1', ['Clopidogrel'])], current: ['NSAIDs nsaid daily'] },
    ]) {
      expect(found(question)).toEqual(['interaction:moderate']);
    }
  });

  it('are not raised between two medicines the patient already takes', () => {
    expect(found({ current: ['Ibuprofen', 'Clopidogrel'] })).toEqual([]);
  });
});

describe('overrides', () => {
  const { warnings } = check({
    lines: [line('a', ['Paracetamol']), line('b', ['Paracetamol'])],
  });
  const [warning] = warnings;
  const given = { key: warning?.key ?? '', lines: ['b', 'a'], reason: 'Split dose' };

  it('are needed for severe warnings only', () => {
    expect(needsReason({ severity: 'severe' })).toBe(true);
    expect(needsReason({ severity: 'moderate' })).toBe(false);
    expect(unexplained(warnings)).toEqual(warnings);
    expect(unexplained(warnings, [given])).toEqual([]);
  });

  it('hold only for the lines they were given for', () => {
    const other = { ...given, lines: ['a', 'c'] };
    expect(warning && overrideFor(warning, [other])).toBeUndefined();
    expect(unexplained(warnings, [other])).toEqual(warnings);
  });
});
