import type { Prescription, PrescriptionLine } from '@clinickel/contracts';
import { describe, expect, it } from 'vitest';
import { newId } from '../ids.ts';
import { addToPrescription, usualMedicines } from './habits.ts';

const line = (brand: string, more: Partial<PrescriptionLine> = {}): PrescriptionLine => ({
  id: newId(),
  brand,
  salts: [],
  form: 'tablet',
  dose: '1 tablet',
  frequency: 'BD',
  food: null,
  duration: { count: 5, unit: 'days' },
  instructions: '',
  ...more,
});
const adult = (...items: PrescriptionLine[]) => ({ items, adult: true });
const child = (...items: PrescriptionLine[]) => ({ items, adult: false });

describe('usual medicines', () => {
  it('are ranked by how often written, with the commonest way of taking each', () => {
    const found = usualMedicines([
      adult(line('Rare')),
      adult(line('Often', { dose: '2 tablets' })),
      adult(line('Often')),
      adult(line('often ', { id: newId() })),
    ]);
    expect(found.map(({ brand, times }) => [brand, times])).toEqual([
      ['Often', 3],
      ['Rare', 1],
    ]);
    expect(found[0]?.usual?.dose).toBe('1 tablet');
  });

  it('take the latest of two equally common ways', () => {
    const [found] = usualMedicines([
      adult(line('A', { frequency: 'TDS' })),
      adult(line('A', { frequency: 'BD' })),
    ]);
    expect(found?.usual?.frequency).toBe('TDS');
  });

  it('never learn a dose from a child or a patient of unknown age', () => {
    const [both] = usualMedicines([
      child(line('A', { dose: '1/4 tablet' })),
      child(line('A', { dose: '1/4 tablet' })),
      adult(line('A')),
    ]);
    expect(both).toMatchObject({ times: 3, usual: { dose: '1 tablet' } });
    expect(usualMedicines([child(line('B'))])[0]?.usual).toBeNull();
  });
});

describe('adding to a prescription', () => {
  const of = (advice: string, ...items: PrescriptionLine[]): Prescription => ({ items, advice });

  it('adds lines with their own IDs and keeps what is written', () => {
    const current = of('Rest', line('A', { dose: '2 tablets' }));
    const source = of('Drink water', line('A'), line('B'));
    const result = addToPrescription(current, source, newId);
    expect(result).toMatchObject({ added: 1, alreadyThere: 1, noRoom: 0, adviceNoRoom: false });
    expect(result.prescription.items[0]).toEqual(current.items[0]);
    expect(result.prescription.items[1]?.brand).toBe('B');
    expect(result.prescription.items[1]?.id).not.toBe(source.items[1]?.id);
    expect(result.prescription.advice).toBe('Rest\nDrink water');
  });

  it('does not repeat advice, and says what had no room', () => {
    const full = of(
      'x'.repeat(995),
      ...Array.from({ length: 30 }, (_, n) => line(`M${String(n)}`)),
    );
    const result = addToPrescription(full, of('Drink water', line('New')), newId);
    expect(result).toMatchObject({ added: 0, noRoom: 1, adviceNoRoom: true });
    expect(result.prescription).toEqual(full);
    const same = addToPrescription(of('Rest well'), of('Rest well'), newId);
    expect(same.prescription.advice).toBe('Rest well');
  });
});
