import type { PrescriptionLine } from '@clinickel/contracts';
import { describe, expect, it } from 'vitest';
import { currentVersions, findingsOf, medicinesInUse } from './signing.ts';

const line = (brand: string, duration: PrescriptionLine['duration']): PrescriptionLine => ({
  id: brand,
  brand,
  salts: [{ name: 'Paracetamol', strength: '500 mg' }],
  form: 'tablet',
  dose: '1',
  frequency: 'OD',
  food: null,
  duration,
  instructions: '',
});

const version = (date: string, number: number, items: PrescriptionLine[], doctor = 'a') => ({
  id: `${date}-${doctor}-${String(number)}`,
  patientId: 'p',
  membershipId: doctor,
  date,
  version: number,
  signedAt: new Date(`${date}T05:00:00Z`),
  items,
});

const names = (versions: ReturnType<typeof version>[], today: string) =>
  medicinesInUse(versions, today).map((one) => one.name);

describe('the version that stands', () => {
  it('is the highest of each doctor and visit, latest visit first', () => {
    const all = [
      version('2027-01-01', 2, []),
      version('2027-01-01', 1, []),
      version('2027-01-02', 1, []),
      version('2027-01-01', 1, [], 'b'),
    ];
    expect(currentVersions(all).map((one) => one.id)).toEqual([
      '2027-01-02-a-1',
      '2027-01-01-a-2',
      '2027-01-01-b-1',
    ]);
  });

  it('is the later signed of two with one number, as two servers apart can make', () => {
    const first = version('2027-01-01', 2, []);
    const second = { ...first, id: 'x', signedAt: new Date('2027-01-01T06:00:00Z') };
    expect(currentVersions([second, first])).toEqual([second]);
  });
});

describe('two records of one person, merged', () => {
  it('keep the prescription of each, though of one doctor and day', () => {
    const one = version('2027-01-01', 1, [line('Kept', 'continue')]);
    const other = { ...version('2027-01-01', 1, [line('Merged', 'continue')]), id: 'x' };
    const both = [one, { ...other, patientId: 'q' }];
    expect(currentVersions(both)).toHaveLength(2);
    expect(
      medicinesInUse(both, '2027-01-02')
        .map((found) => found.name)
        .sort(),
    ).toEqual(['Kept', 'Merged']);
  });
});

describe('medicines still in use', () => {
  it('ends a course on its last day', () => {
    const signed = [version('2027-01-01', 1, [line('Five', { count: 5, unit: 'days' })])];
    expect(names(signed, '2027-01-05')).toEqual(['Five']);
    expect(names(signed, '2027-01-06')).toEqual([]);
    expect(medicinesInUse(signed, '2027-01-01')[0]?.until).toBe('2027-01-06');
  });

  it('keeps a continued one, and one of no stated length, for a while only', () => {
    const signed = [version('2027-01-01', 1, [line('Long', 'continue'), line('Open', null)])];
    expect(names(signed, '2027-01-30')).toEqual(['Long', 'Open']);
    expect(names(signed, '2027-01-31')).toEqual(['Long']);
    expect(names(signed, '2027-07-01')).toEqual([]);
  });

  it('drops a line taken out by a correction', () => {
    const signed = [
      version('2027-01-01', 1, [line('Wrong', 'continue')]),
      version('2027-01-01', 2, []),
    ];
    expect(names(signed, '2027-01-01')).toEqual([]);
  });

  it('lets the latest prescription of a medicine speak for it', () => {
    const signed = [
      version('2027-01-01', 1, [line('Same', 'continue')]),
      version('2027-01-10', 1, [line('Same', { count: 3, unit: 'days' })]),
    ];
    expect(names(signed, '2027-01-11')).toEqual(['Same']);
    expect(names(signed, '2027-01-13')).toEqual([]);
  });
});

describe('what a safety report says', () => {
  it('differs when a warning or a gap is new', () => {
    const before = findingsOf({ warnings: [], notChecked: [{ what: 'allergies_not_recorded' }] });
    const after = findingsOf({
      warnings: [],
      notChecked: [{ what: 'allergies_not_recorded' }, { what: 'medicine', name: 'Mix' }],
    });
    expect(after.filter((one) => !before.includes(one))).toEqual(['medicine:Mix']);
  });
});
