import type { Medicine, MedicineForm } from '@clinickel/contracts';
import { describe, expect, it } from 'vitest';
import { describeSalts, medicineKey } from './medicine.ts';
import { createMedicineIndex, searchMedicines } from './search.ts';

const medicine = (
  brand: string | null,
  salts: [string, string][],
  form: MedicineForm = 'tablet',
  source: Medicine['source'] = 'reference',
): Medicine => ({
  id: `${brand} ${salts} ${form} ${source}`,
  brand,
  salts: salts.map(([name, strength]) => ({ name, strength })),
  form,
  source,
});

const catalogue = createMedicineIndex([
  medicine('Febrinil', [['Paracetamol', '500 mg']]),
  medicine('Febrinil', [['Paracetamol', '650 mg']]),
  medicine('Febrinil Plus', [
    ['Paracetamol', '500 mg'],
    ['Caffeine', '30 mg'],
  ]),
  medicine(null, [['Paracetamol', '500 mg']]),
  medicine('Moxilin', [['Amoxicillin', '500 mg']], 'capsule'),
  medicine('Moxilin CV', [
    ['Amoxicillin', '500 mg'],
    ['Clavulanic acid', '125 mg'],
  ]),
  medicine('Cetzen', [['Cetirizine', '10 mg']]),
  medicine('Levzen', [['Levocetirizine', '5 mg']]),
]);

const found = (text: string) =>
  searchMedicines([catalogue], text).results.map(
    ({ brand, salts, exact }) => `${brand ?? '-'}: ${describeSalts(salts)}${exact ? '' : ' ?'}`,
  );

describe('medicine search', () => {
  it('finds by brand or salt as it is being typed', () => {
    expect(found('febr')).toHaveLength(3);
    expect(found('cetir')).toEqual(['Cetzen: Cetirizine 10 mg']);
    expect(found('clav')).toEqual(['Moxilin CV: Amoxicillin 500 mg + Clavulanic acid 125 mg']);
  });

  it.each(['paracetmol', 'parasitamol', 'paracetaml', 'praacetamol', 'Paracetamoll'])(
    'forgives %s, and says it was respelt',
    (typed) => {
      const results = found(typed);
      expect(results).toHaveLength(4);
      expect(results.every((line) => line.endsWith('?'))).toBe(true);
    },
  );

  it('forgives a misspelt brand and a combination salt', () => {
    expect(found('moxiln cv')[0]).toMatch(/^Moxilin CV/);
    expect(found('amoxycilin clavulinic')).toHaveLength(1);
  });

  it('never respells a figure', () => {
    expect(found('febrinil 650')).toEqual(['Febrinil: Paracetamol 650 mg']);
    expect(found('febrinil650')).toEqual(['Febrinil: Paracetamol 650 mg']);
    expect(found('paracetamol 600')).toEqual([]);
  });

  it('needs every word, and two letters', () => {
    expect(found('febrinil cetirizine')).toEqual([]);
    expect(found('p')).toEqual([]);
    expect(found('  ')).toEqual([]);
    expect(found('zzzzzz')).toEqual([]);
    // Too short to guess at.
    expect(found('cte')).toEqual([]);
  });

  it('narrows by form and finds a name in two parts typed as one', () => {
    expect(found('amoxicillin capsule')).toEqual(['Moxilin: Amoxicillin 500 mg']);
    expect(found('febrinilplus')[0]).toMatch(/^Febrinil Plus/);
  });

  it('puts what was spelt as typed first, then brands, then single salts', () => {
    // "cetirizine" is also two letters from the start of nothing else here.
    expect(found('cetirizine')[0]).toBe('Cetzen: Cetirizine 10 mg');
    expect(found('paracetamol 500').at(-1)).toMatch(/Caffeine/);
    expect(found('moxilin')[0]).toBe('Moxilin: Amoxicillin 500 mg');
  });

  it("merges the clinic's own medicines in, ahead of the database and without repeats", () => {
    const own = createMedicineIndex([
      medicine('Cetzen', [['cetirizine', '10mg']], 'tablet', 'clinic'),
      medicine('Cetzen', [['Cetirizine', '5 mg']], 'syrup', 'clinic'),
    ]);
    const { results } = searchMedicines([catalogue, own], 'cetzen');
    // A look-alike name is still offered, last and marked.
    expect(results.map(({ source, form, exact }) => `${source} ${form} ${exact}`)).toEqual([
      'clinic syrup true',
      'clinic tablet true',
      'reference tablet false',
    ]);
  });

  it('stops at the limit and says there are more', () => {
    const answer = searchMedicines([catalogue], 'paracetamol', 2);
    expect(answer.results).toHaveLength(2);
    expect(answer.more).toBe(true);
  });

  it('stays quick with a large catalogue', () => {
    const many = createMedicineIndex(
      Array.from({ length: 50_000 }, (_, i) =>
        medicine(`Brand${'abcdefghij'[i % 10]}${i}`, [['Paracetamol', `${i % 900} mg`]]),
      ),
    );
    const started = Date.now();
    expect(searchMedicines([many], 'parcetamol').more).toBe(true);
    // Generous: this only catches a search that has become quadratic.
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('the same medicine', () => {
  it('is the same however it was typed', () => {
    const one = medicine('Moxi-Lin', [
      ['Amoxicillin', '500mg'],
      ['Clavulanic Acid', '125 mg'],
    ]);
    const other = medicine('moxilin', [
      ['clavulanic acid', '125mg'],
      ['amoxicillin', '500 mg'],
    ]);
    expect(medicineKey(one)).toBe(medicineKey(other));
    expect(medicineKey(one)).not.toBe(medicineKey({ ...other, form: 'syrup' }));
  });
});
